package gitserver

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/repos"
)

// The services of Git's smart HTTP protocol.
const (
	uploadPack  = "git-upload-pack"
	receivePack = "git-receive-pack"
)

// pushOverhead is what a push's body holds beside its pack: its ref updates and capabilities.
const pushOverhead = 1 << 20

// gitProtocol is what a Git-Protocol header may say, as git http-backend passes it on.
var gitProtocol = regexp.MustCompile(`^[A-Za-z0-9=:._-]+$`)

// infoRefs advertises the repository's refs for a fetch or a push, from one snapshot.
func (s *Server) infoRefs(w http.ResponseWriter, r *http.Request, req request) {
	service := r.URL.Query().Get("service")
	switch service {
	case uploadPack:
	case receivePack:
		if !mayPush(w, req) {
			return
		}
	default:
		http.Error(w, "Cobranch serves Git's smart HTTP protocol only: ask for service git-upload-pack or git-receive-pack", http.StatusForbidden)
		return
	}
	env := s.protocolEnv(r, service, req.visiting)
	dir, remove, ok := s.serveWorkspace(w, r, req, opInfoRefs)
	if !ok {
		return
	}
	defer remove()
	w.Header().Set("Content-Type", "application/x-"+service+"-advertisement")
	noCache(w)
	// As git http-backend does, protocol v2's advertisement starts with its capabilities instead of the service.
	if len(env) == 0 {
		_, _ = io.WriteString(w, pktLine("# service="+service+"\n")+"0000") // a client gone away gets nothing more
	}
	s.run(r.Context(), w, nil, env, strings.TrimPrefix(service, "git-"), "--stateless-rpc", "--advertise-refs", dir)
}

// fetchEnv is what git upload-pack runs with for a fetch, beside protocol, its variables of the protocol. Git keeps up
// to 96 MiB of the objects it expands while it builds a pack, for each fetch, and a burst of fetches ran the server out
// of memory. On Cobranch's own repository, in ten packs, a checkout with 8 MiB takes a tenth longer.
func fetchEnv(protocol ...string) []string {
	return append([]string{"GIT_CONFIG_COUNT=1", "GIT_CONFIG_KEY_0=core.deltaBaseCacheLimit", "GIT_CONFIG_VALUE_0=8m"}, protocol...)
}

// uploadPack serves a fetch's negotiation and pack, from one snapshot, and a visitor's only of what its refs reach
// (mayWant).
func (s *Server) uploadPack(w http.ResponseWriter, r *http.Request, req request) {
	body, ok := requestBody(w, r, uploadPack)
	if !ok {
		return
	}
	var wants []string
	if req.visiting {
		var err error
		if wants, body, err = readWants(body); err != nil {
			http.Error(w, "the fetch's packet lines can't be read", http.StatusBadRequest)
			return
		}
	}
	env := s.protocolEnv(r, uploadPack, req.visiting)
	if len(env) > 0 {
		start, err := io.ReadAll(io.LimitReader(body, maxCheckoutRequestSize+1))
		if err != nil {
			http.Error(w, "the fetch's request can't be read", http.StatusBadRequest)
			return
		}
		if len(start) <= maxCheckoutRequestSize && isCheckout(string(start)) {
			s.serveCheckout(w, r, req, env, start)
			return
		}
		body = io.MultiReader(bytes.NewReader(start), body)
	}
	dir, remove, ok := s.serveWorkspace(w, r, req, opUploadPack)
	if !ok {
		return
	}
	defer remove()
	if !s.mayWant(w, r, req, dir, wants) {
		return
	}
	w.Header().Set("Content-Type", "application/x-git-upload-pack-result")
	noCache(w)
	s.run(r.Context(), w, body, fetchEnv(env...), "upload-pack", "--stateless-rpc", dir)
}

// serveCheckout serves a checkout's request (isCheckout) with the answer that every request like it gets, which the
// first of them builds from a snapshot read then.
func (s *Server) serveCheckout(w http.ResponseWriter, r *http.Request, req request, env []string, body []byte) {
	key := checkoutKey(sha256.Sum256(slices.Concat(req.repo.ID[:], []byte(strings.Join(env, "\n")+"\n"), body)))
	checkout, err := s.checkouts.open(r.Context(), key, func(ctx context.Context, answer io.Writer) error {
		err := s.buildCheckout(ctx, req.repo.ID, env, body, answer)
		if err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "Building a checkout failed", "repository", req.repo.ID, "error", err)
		}
		return err
	})
	if err != nil {
		slog.ErrorContext(r.Context(), "Starting a checkout failed", "repository", req.repo.ID, "error", err)
		http.Error(w, "the checkout could not start", http.StatusInternalServerError)
		return
	}
	defer s.checkouts.leave(key, checkout)
	if _, err := checkout.wait(r.Context(), 0); err != nil && !errors.Is(err, io.EOF) {
		http.Error(w, "the repository could not be read", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/x-git-upload-pack-result")
	noCache(w)
	// A client gone away gets nothing more, and a build cut short was logged where it failed.
	_ = checkout.copyTo(r.Context(), flushing{w: w, rc: http.NewResponseController(w)})
}

// buildCheckout writes to answer what git upload-pack answers a checkout's request.
func (s *Server) buildCheckout(ctx context.Context, repoID uuid.UUID, env []string, body []byte, answer io.Writer) error {
	dir, remove, err := s.snapshotWorkspace(ctx, repoID, opUploadPack, false)
	if err != nil {
		return err
	}
	defer remove()
	return s.gitTo(ctx, answer, bytes.NewReader(body), fetchEnv(env...), "upload-pack", "--stateless-rpc", dir)
}

// receivePack serves a push: Git checks and indexes its objects into the throwaway repository's quarantine, and its
// pre-receive hook calls back into this server, which has the push recorded before Git answers the client.
func (s *Server) receivePack(w http.ResponseWriter, r *http.Request, req request) {
	if !mayPush(w, req) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, s.cfg.MaxPushSize+pushOverhead)
	body, ok := requestBody(w, r, receivePack)
	if !ok {
		return
	}
	id, err := uuid.NewV7()
	if err != nil {
		slog.ErrorContext(r.Context(), "Making a push's ID failed", "error", err)
		http.Error(w, "the push could not start", http.StatusInternalServerError)
		return
	}
	dir, remove, ok := s.serveWorkspace(w, r, req, opRecvPack)
	if !ok {
		return
	}
	defer remove()
	token := s.expect(&pendingPush{ctx: r.Context(), id: id, repo: req.repo, pusher: req.viewer.User.ID, bypass: slices.Contains(req.permissions, repos.PermBypass),
		mayMerge: slices.Contains(req.permissions, repos.PermMerge), dir: dir, received: time.Now(), transport: git.TransportHTTPS})
	defer s.forget(token)
	w.Header().Set("Content-Type", "application/x-git-receive-pack-result")
	noCache(w)
	s.run(r.Context(), w, body, []string{HookURLEnv + "=" + s.hookURL, HookTokenEnv + "=" + token}, "receive-pack", "--stateless-rpc", dir)
}

// mayPush answers 403 to a request whose credential reads the repository but may not push to it.
func mayPush(w http.ResponseWriter, req request) bool {
	if slices.Contains(req.permissions, repos.PermPush) {
		return true
	}
	http.Error(w, "You may read this repository, but not push to it", http.StatusForbidden)
	return false
}

// serveWorkspace builds the request's throwaway repository for op from a snapshot read now, or answers 500.
func (s *Server) serveWorkspace(w http.ResponseWriter, r *http.Request, req request, op string) (string, func(), bool) {
	dir, remove, err := s.snapshotWorkspace(r.Context(), req.repo.ID, op, req.visiting)
	if err != nil {
		slog.ErrorContext(r.Context(), "Building a repository failed", "repository", req.repo.ID, "error", err)
		http.Error(w, "the repository could not be read", http.StatusInternalServerError)
		return "", nil, false
	}
	return dir, remove, true
}

// snapshotWorkspace builds a throwaway repository of the repository from a snapshot read now, for op, which its
// metrics name, and for a visitor or not (repoConfig). The cache then drops the repository's packs the snapshot no
// longer lists. Removing it records the disk it took.
func (s *Server) snapshotWorkspace(ctx context.Context, repoID uuid.UUID, op string, visiting bool) (string, func(), error) {
	readAt := time.Now()
	snapshot, err := s.snaps.Snapshot(ctx, repoID)
	if err != nil {
		return "", nil, fmt.Errorf("reading the repository's snapshot: %w", err)
	}
	dir, remove, err := s.workspace(ctx, repoID, snapshot, visiting)
	if err != nil {
		return "", nil, err
	}
	s.metrics.built(ctx, op, readAt)
	s.cache.retain(repoID, snapshot.Packs, readAt)
	measured := func() {
		s.metrics.removed(context.WithoutCancel(ctx), op, dir)
		remove()
	}
	return dir, measured, nil
}

// protocolEnv passes the client's Git-Protocol header on to git upload-pack, which reads it from GIT_PROTOCOL, when
// it asks for protocol v2; receive-pack speaks v0 alone, and so does a visitor's fetch, since v2's upload-pack serves
// any object a fetch wants, whatever its configuration says, and the Git server reads wants in v0 alone (unreached).
func (s *Server) protocolEnv(r *http.Request, service string, visiting bool) []string {
	protocol := r.Header.Get("Git-Protocol")
	if service != uploadPack || visiting || !gitProtocol.MatchString(protocol) || !strings.Contains(protocol, "version=2") {
		return nil
	}
	return []string{"GIT_PROTOCOL=" + protocol}
}

// requestBody returns the request's body, decompressed when the client gzipped it, as Git does a large fetch's
// negotiation, or answers 415 for a body that isn't service's request.
func requestBody(w http.ResponseWriter, r *http.Request, service string) (io.Reader, bool) {
	if r.Header.Get("Content-Type") != "application/x-"+service+"-request" {
		http.Error(w, "the body must be application/x-"+service+"-request", http.StatusUnsupportedMediaType)
		return nil, false
	}
	if r.Header.Get("Content-Encoding") != "gzip" {
		return r.Body, true
	}
	body, err := gzip.NewReader(r.Body)
	if err != nil {
		http.Error(w, "the body is not gzip", http.StatusBadRequest)
		return nil, false
	}
	return body, true
}

// run runs the git CLI's args with stdin, streaming its output to w as it comes, so a client sees progress. Once
// output has started, a failure can only end the response, so it is logged.
func (s *Server) run(ctx context.Context, w http.ResponseWriter, stdin io.Reader, env []string, args ...string) {
	if err := s.gitTo(ctx, flushing{w: w, rc: http.NewResponseController(w)}, stdin, env, args...); err != nil && ctx.Err() == nil {
		slog.ErrorContext(ctx, "Running git failed", "command", args[0], "error", err)
	}
}

// gitTo runs the git CLI's args with stdin, and writes its output to out as it comes.
func (s *Server) gitTo(ctx context.Context, out io.Writer, stdin io.Reader, env []string, args ...string) error {
	var stderr bytes.Buffer
	cmd := s.git(ctx, env, args...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = stdin, out, &limited{buf: &stderr, n: 4096}
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("git %s: %w: %s", args[0], err, strings.TrimSpace(stderr.String()))
	}
	return nil
}

// flushing writes to a response and flushes it at once.
type flushing struct {
	w  io.Writer
	rc *http.ResponseController
}

func (f flushing) Write(p []byte) (int, error) {
	n, err := f.w.Write(p)
	if err != nil {
		return n, fmt.Errorf("writing the response: %w", err)
	}
	_ = f.rc.Flush() // a writer that can't flush sends the bytes when the response ends
	return n, nil
}

// limited keeps the first n bytes written to it and drops the rest.
type limited struct {
	buf *bytes.Buffer
	n   int
}

func (l *limited) Write(p []byte) (int, error) {
	if room := l.n - l.buf.Len(); room > 0 {
		l.buf.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}

// pktLine frames s as one of Git's packet lines.
func pktLine(s string) string {
	return fmt.Sprintf("%04x%s", len(s)+4, s)
}

// noCache tells proxies and clients never to keep a response, as git http-backend does.
func noCache(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-cache, max-age=0, must-revalidate")
	w.Header().Set("Expires", "Fri, 01 Jan 1980 00:00:00 GMT")
	w.Header().Set("Pragma", "no-cache")
}

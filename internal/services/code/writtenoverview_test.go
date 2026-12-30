package code_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/secrets"
)

// storedSecret is the value of a secret that an organization keeps in Cobranch.
const storedSecret = "a-value-stored-in-cobranch"

// secretValues is a fake SecretValues: the secrets of every organization, and fail, which fails opening them.
type secretValues struct {
	stored []secrets.Received
	fail   error
}

func (v secretValues) Values(context.Context, uuid.UUID, int, int64) ([]secrets.Received, error) {
	return v.stored, v.fail
}

// overviewAsker is a fake ModelAsker: it answers answer, or fails with fail, having read and written usage.
type overviewAsker struct {
	answer  string
	fail    error
	usage   agents.Usage
	prompts []string
}

func (a *overviewAsker) Ask(_ context.Context, _, _ string, _ []byte, _, prompt string) (string, agents.Usage, error) {
	a.prompts = append(a.prompts, prompt)
	return a.answer, a.usage, a.fail
}

// overviewCleaner is a fake OverviewCleaner: it takes "!" out, answers how pathOf writes each path between brackets, and
// refuses "unclean".
type overviewCleaner struct{}

func (overviewCleaner) Clean(markdown string, pathOf func(string) string) (string, error) {
	if strings.Contains(markdown, "unclean") {
		return "", errors.New("unclean")
	}
	before, rest, found := strings.Cut(strings.ReplaceAll(markdown, "!", ""), "[")
	if !found {
		return before, nil
	}
	path, after, _ := strings.Cut(rest, "]")
	return before + "[" + pathOf(path) + "]" + after, nil
}

// overviewFixture is a fixture whose service writes overviews: its repository is at commit sha(5), whose history holds
// sha(4), and its organization's default model is deepseek/flash.
type overviewFixture struct {
	*fixture
	orgID  uuid.UUID
	asker  *overviewAsker
	keys   *keys
	values *secretValues
}

func newOverviewFixture(files map[string]string) *overviewFixture {
	f := newFixture()
	secretID := uuid.New()
	o := &overviewFixture{fixture: f, orgID: f.orgs.Repos[f.repo], keys: &keys{values: map[uuid.UUID][]byte{secretID: []byte("sk-test")}},
		asker: &overviewAsker{answer: "It launches rockets.", usage: agents.Usage{Model: "flash", InputTokens: 1000, OutputTokens: 10}}, values: &secretValues{}}
	f.store.DefaultModels = map[uuid.UUID]code.DefaultModel{o.orgID: {Provider: "deepseek", Model: "flash", SecretID: secretID,
		Prices: []byte(`{"input_cost_per_token": 3e-06, "output_cost_per_token": 1.5e-05}`)}}
	f.objects.Commit(sha(5), files)
	f.objects.Logs[sha(5)] = []code.LogEntry{{SHA: sha(5)}, {SHA: sha(4)}}
	f.service.WithOverviews(f.objects, o.values, o.keys, o.asker, overviewCleaner{})
	return o
}

// due is the fixture's repository due at sha(5), with deepseek/flash as its model now and at the last look, which left
// last.
func (f *overviewFixture) due(last code.OverviewLook) code.OverviewDue {
	return code.OverviewDue{OrgID: f.orgID, RepoID: f.repo, Head: sha(5), Model: "deepseek/flash", LastModel: "deepseek/flash", Last: last}
}

// refresh refreshes the overview of due, and answers what was recorded for it, nil for nothing.
func (f *overviewFixture) refresh(t *testing.T, due code.OverviewDue) (*code.OverviewLook, error) {
	t.Helper()
	f.store.Overviews.Due = []code.OverviewDue{due}
	err := f.service.RefreshOverviews(t.Context())
	if err != nil {
		err = fmt.Errorf("refreshing the overviews: %w", err)
	}
	if f.objects.Opened != f.objects.Closed {
		t.Errorf("opened %d readers and closed %d", f.objects.Opened, f.objects.Closed)
	}
	look, ok := f.store.Overviews.Looks[f.repo]
	if !ok {
		return nil, err
	}
	return &look, err
}

// wantNear fails t unless got is within a minute of want from now.
func wantNear(t *testing.T, what string, got time.Time, want time.Duration) {
	t.Helper()
	if d := time.Until(got) - want; d.Abs() > time.Minute {
		t.Errorf("%s is %v from now, want %v", what, time.Until(got), want)
	}
}

func TestRefreshOverviewsWrites(t *testing.T) {
	files := map[string]string{"main.go": "package main\n", "cmd/server/main.go": "package main\n"}
	written := func(digest string) *code.OverviewText {
		return &code.OverviewText{Markdown: "Old.", Commit: sha(4), Digest: digest, WrittenAt: time.Now().Add(-time.Hour)}
	}
	for _, tt := range []struct {
		name      string
		answer    string
		last      code.OverviewLook
		lastModel string
		want      string
	}{
		{name: "the first one", answer: "It launches rockets!", want: "It launches rockets"},
		{name: "a link to a directory of its files", answer: "See [cmd/server].", want: "See [cmd/server/]."},
		{name: "a link to a path it lacks", answer: "See [internal].", want: "See []."},
		{name: "in place of an old one, once it may be asked again", answer: "New.", last: code.OverviewLook{Needed: true, Text: written("old"), AskAfter: time.Now().Add(-time.Second)}, want: "New."},
		{name: "after a failure", answer: "New.", last: code.OverviewLook{Needed: true, Failure: &code.OverviewFailure{Reason: code.OverviewKeyRefused}, Pending: true}, want: "New."},
		{name: "at once by another model", answer: "New.", last: code.OverviewLook{Needed: true, Text: written("old"), AskAfter: time.Now().Add(time.Hour)},
			lastModel: "openai/gpt", want: "New."},
	} {
		t.Run(tt.name, func(t *testing.T) {
			f := newOverviewFixture(files)
			f.asker.answer = tt.answer
			due := f.due(tt.last)
			if tt.lastModel != "" {
				due.LastModel = tt.lastModel
			}
			look, err := f.refresh(t, due)
			if err != nil || look == nil || look.Text == nil {
				t.Fatalf("recorded %+v, %v; want an overview", look, err)
			}
			if look.Text.Markdown != tt.want || look.Text.Commit != sha(5) || !look.Needed || look.Failure != nil || look.Pending {
				t.Errorf("recorded %+v with text %+v, want %q of %s", look, look.Text, tt.want, sha(5))
			}
			wantNear(t, "the overview", look.Text.WrittenAt, 0)
			wantNear(t, "the next question", look.AskAfter, 6*time.Hour)
			spend := []code.RepositorySpend{{OrgID: f.orgID, RepoID: f.repo, Purpose: code.SpendOnOverview, Model: f.store.DefaultModels[f.orgID], Usage: f.asker.usage, Cost: 3150}}
			if diff := cmp.Diff(spend, f.store.Spends); diff != "" {
				t.Errorf("spend (-want +got):\n%s", diff)
			}
		})
	}
}

// TestRefreshOverviewsKeeps checks what a look leaves without asking the model.
func TestRefreshOverviewsKeeps(t *testing.T) {
	files := map[string]string{"main.go": "package main\n"}
	f := newOverviewFixture(files)
	first, err := f.refresh(t, f.due(code.OverviewLook{}))
	if err != nil || first == nil || first.Text == nil {
		t.Fatalf("recorded %+v, %v; want an overview", first, err)
	}
	text := *first.Text
	text.Commit = sha(4)
	other := text
	other.Digest = "of other code"
	gone := text
	gone.Commit = sha(9)
	later := time.Now().Add(time.Hour)
	failure := &code.OverviewFailure{FailedAt: time.Now(), Reason: code.OverviewProviderFailed}
	for _, tt := range []struct {
		name  string
		files map[string]string
		last  code.OverviewLook
		model *string
		want  code.OverviewLook
	}{
		{name: "none with a README, though there was one", files: map[string]string{"README.md": "# Rockets\n"}, last: code.OverviewLook{Needed: true, Text: &text, AskAfter: later},
			want: code.OverviewLook{AskAfter: later}},
		{name: "none without a file", files: map[string]string{}},
		{name: "a README that went before it may be asked again", files: files, last: code.OverviewLook{AskAfter: later},
			want: code.OverviewLook{Needed: true, AskAfter: later, Pending: true}},
		{name: "the same code: the same overview", files: files, last: code.OverviewLook{Needed: true, Text: &text, AskAfter: later},
			want: code.OverviewLook{Needed: true, Text: &text, AskAfter: later}},
		{name: "the code it was written from is back after a failure", files: files, last: code.OverviewLook{Needed: true, Text: &text, Failure: failure, AskAfter: later, Pending: true},
			want: code.OverviewLook{Needed: true, Text: &text, AskAfter: later}},
		{name: "other code before it may be asked again", files: files, last: code.OverviewLook{Needed: true, Text: &other, AskAfter: later},
			want: code.OverviewLook{Needed: true, Text: &other, AskAfter: later, Pending: true}},
		{name: "a failure before it may be asked again", files: files, last: code.OverviewLook{Needed: true, Failure: failure, AskAfter: later, Pending: true},
			want: code.OverviewLook{Needed: true, Failure: failure, AskAfter: later, Pending: true}},
		{name: "no text whose commit left main", files: files, last: code.OverviewLook{Needed: true, Text: &gone, AskAfter: later},
			want: code.OverviewLook{Needed: true, AskAfter: later, Pending: true}},
		{name: "without a model, a text whose commit main holds", files: files, last: code.OverviewLook{Needed: true, Text: &other}, model: new(string),
			want: code.OverviewLook{Needed: true, Text: &other}},
		{name: "without a model, no text whose commit left main, nor a failure", files: files, last: code.OverviewLook{Needed: true, Text: &gone, Failure: failure, AskAfter: later},
			model: new(string), want: code.OverviewLook{Needed: true, AskAfter: later}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			f := newOverviewFixture(tt.files)
			due := f.due(tt.last)
			if tt.model != nil {
				due.Model = *tt.model
			}
			got, err := f.refresh(t, due)
			if err != nil || got == nil {
				t.Fatalf("recorded %+v, %v; want a look", got, err)
			}
			if diff := cmp.Diff(tt.want, *got); diff != "" {
				t.Errorf("recorded (-want +got):\n%s", diff)
			}
			if len(f.asker.prompts) > 0 {
				t.Errorf("asked the model %d times, want none", len(f.asker.prompts))
			}
		})
	}
}

// TestRefreshOverviewsLeaking checks that a look drops an overview that holds a secret, which its organization may have
// stored after the overview was written, with a model or without.
func TestRefreshOverviewsLeaking(t *testing.T) {
	later := time.Now().Add(time.Hour)
	for _, tt := range []struct {
		name, model string
		want        code.OverviewLook
	}{
		{name: "with a model, which is asked again in its time", model: "deepseek/flash", want: code.OverviewLook{Needed: true, AskAfter: later, Pending: true}},
		{name: "without a model", want: code.OverviewLook{Needed: true, AskAfter: later}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			f := newOverviewFixture(map[string]string{"main.go": "package main\n"})
			f.values.stored = []secrets.Received{{Label: secrets.Label{ID: uuid.New(), Name: "TOKEN"}, Value: []byte(storedSecret)}}
			due := f.due(code.OverviewLook{Needed: true, AskAfter: later, Text: &code.OverviewText{Markdown: "Set " + storedSecret + ".", Commit: sha(4), WrittenAt: now}})
			due.Model = tt.model
			got, err := f.refresh(t, due)
			if err != nil || got == nil {
				t.Fatalf("recorded %+v, %v; want a look", got, err)
			}
			if diff := cmp.Diff(tt.want, *got); diff != "" {
				t.Errorf("recorded (-want +got):\n%s", diff)
			}
		})
	}
}

func TestRefreshOverviewsFails(t *testing.T) {
	text := &code.OverviewText{Markdown: "Old.", Commit: sha(4), Digest: "old", WrittenAt: time.Now().Add(-9 * time.Hour)}
	for _, tt := range []struct {
		name     string
		set      func(*overviewFixture)
		want     code.OverviewFailureReason // "" for a failure of Cobranch's own, which puts the look off
		wantNext time.Duration
		wantCost agents.USD
	}{
		{name: "no key", set: func(f *overviewFixture) {
			f.store.DefaultModels[f.orgID] = code.DefaultModel{Provider: "deepseek", Model: "flash"}
		},
			want: code.OverviewKeyMissing, wantNext: time.Hour},
		{name: "a key that doesn't open", set: func(f *overviewFixture) { f.keys.fail = errors.New("sealed") }, want: code.OverviewKeyMissing, wantNext: time.Hour},
		{name: "a key that the provider refuses", set: func(f *overviewFixture) {
			f.asker.fail, f.asker.usage = fmt.Errorf("401: %w", agents.ErrKeyRefused), agents.Usage{}
		}, want: code.OverviewKeyRefused, wantNext: time.Hour},
		{name: "a provider that is down", set: func(f *overviewFixture) { f.asker.fail, f.asker.usage = errors.New("503"), agents.Usage{} },
			want: code.OverviewProviderFailed, wantNext: time.Hour},
		{name: "a failure that cost", set: func(f *overviewFixture) { f.asker.fail = errors.New("stopped for its content") },
			want: code.OverviewProviderFailed, wantNext: 6 * time.Hour, wantCost: 3150},
		{name: "an empty answer", set: func(f *overviewFixture) { f.asker.answer = " \n" }, want: code.OverviewAnswerUnusable, wantNext: 6 * time.Hour, wantCost: 3150},
		{name: "an answer that can't be cleaned", set: func(f *overviewFixture) { f.asker.answer = "unclean" }, want: code.OverviewAnswerUnusable, wantNext: 6 * time.Hour, wantCost: 3150},
		{name: "an answer without end", set: func(f *overviewFixture) { f.asker.answer = strings.Repeat("word ", 10_000) },
			want: code.OverviewAnswerUnusable, wantNext: 6 * time.Hour, wantCost: 3150},
		{name: "an answer that holds a secret", set: func(f *overviewFixture) {
			f.asker.answer = "It launches rockets with " + storedSecret + "."
			f.values.stored = []secrets.Received{{Label: secrets.Label{ID: uuid.New(), Name: "TOKEN"}, Value: []byte(storedSecret)}}
		}, want: code.OverviewAnswerUnusable, wantNext: 6 * time.Hour, wantCost: 3150},
		{name: "the organization's secrets don't open", set: func(f *overviewFixture) { f.values.fail = errors.New("no key") }},
		{name: "the Git server fails", set: func(f *overviewFixture) { f.objects.Fail = errors.New("down") }},
	} {
		t.Run(tt.name, func(t *testing.T) {
			f := newOverviewFixture(map[string]string{"main.go": "package main\n"})
			tt.set(f)
			look, err := f.refresh(t, f.due(code.OverviewLook{Needed: true, Text: text}))
			if err == nil {
				t.Error("got no error, want the failure")
			}
			if tt.want == "" {
				if look != nil || f.store.Overviews.Deferred[f.repo] != time.Hour || len(f.asker.prompts) > 0 {
					t.Errorf("recorded %+v, put off for %v and asked %d times; want it put off for an hour alone", look, f.store.Overviews.Deferred[f.repo], len(f.asker.prompts))
				}
				return
			}
			if look == nil || look.Failure == nil || look.Failure.Reason != tt.want || !look.Pending || look.Text != text {
				t.Fatalf("recorded %+v, want failure %s beside the old text", look, tt.want)
			}
			wantNear(t, "the failure", look.Failure.FailedAt, 0)
			wantNear(t, "the next question", look.AskAfter, tt.wantNext)
			if cost := f.spent(); cost != tt.wantCost {
				t.Errorf("recorded a cost of %d, want %d", cost, tt.wantCost)
			}
		})
	}
}

// spent is what the calls of the model cost that were recorded.
func (f *overviewFixture) spent() agents.USD {
	var cost agents.USD
	for _, s := range f.store.Spends {
		cost += s.Cost
	}
	return cost
}

// TestRefreshOverviewsTurnedOff checks that no code leaves for the model once the organization turned overviews off,
// though its repository was claimed before, and that the overview stays due for when they are turned on again.
func TestRefreshOverviewsTurnedOff(t *testing.T) {
	f := newOverviewFixture(map[string]string{"main.go": "package main\n"})
	f.store.Overviews.TurnedOff = map[uuid.UUID]bool{f.orgID: true}
	look, err := f.refresh(t, f.due(code.OverviewLook{}))
	if err != nil || look == nil || look.Text != nil || !look.Pending || len(f.asker.prompts) > 0 {
		t.Errorf("recorded %+v, %v and asked %d times; want a pending overview and no question", look, err, len(f.asker.prompts))
	}
}

// TestOverviewDigest checks what the model reads of a repository.
func TestOverviewDigest(t *testing.T) {
	const token = storedSecret
	long := strings.Repeat("line of a long file\n", 1000)
	many := map[string]string{}
	for i := range 3000 {
		many[fmt.Sprintf("internal/package%04d/file.go", i)] = "package file\n" + strings.Repeat("// words\n", 100)
	}
	for _, tt := range []struct {
		name   string
		files  map[string]string
		want   []string
		absent []string
		order  []string
	}{
		{name: "paths, then the files that say most first", files: map[string]string{"go.mod": "module rockets\n", "main.go": "package main\n", "internal/engine.go": "package internal\n",
			"data.csv": "1,2\n"},
			want:  []string{"Files:\ndata.csv\ngo.mod\nmain.go\ninternal/engine.go\n"},
			order: []string{"=== go.mod\nmodule rockets\n", "=== main.go\npackage main\n", "=== internal/engine.go\npackage internal\n", "=== data.csv\n1,2\n"}},
		{name: "a file named for its secrets isn't even listed", files: map[string]string{"main.go": "package main\n", ".env": "A=1\n", "deploy/.env.production": "A=1\n", "key.pem": "x\n",
			"secrets.yaml": "a: b\n", "secrets.go": "package main\n"},
			want: []string{"main.go", "secrets.go"}, absent: []string{".env", "key.pem", "secrets.yaml"}},
		{name: "a file that holds a stored secret is listed, not read", files: map[string]string{"main.go": "package main\n", "config.go": "const token = \"" + token + "\"\n"},
			want: []string{"config.go\n"}, absent: []string{token, "=== config.go"}},
		{name: "a secret past where a file is cut leaves it out too", files: map[string]string{"main.go": long + token}, absent: []string{token, "=== main.go"}},
		{name: "a file that holds what looks like a secret", files: map[string]string{"main.go": "-----BEGIN RSA " + "PRIVATE KEY-----\n" + strings.Repeat("MIIEowIBAAKCAQEA0Z3VS5JJcds3xfn\n", 20) + "-----END RSA " + "PRIVATE KEY-----\n"},
			absent: []string{"=== main.go"}},
		{name: "a generated file and a binary one", files: map[string]string{"main.go": "package main\n", "api.pb.go": "// Code generated by protoc. DO NOT EDIT.\n", "logo.bin": "\x00\x01"},
			want: []string{"main.go"}, absent: []string{"api.pb.go", "=== logo.bin"}},
		{name: "a long file is cut", files: map[string]string{"main.go": long}, want: []string{"=== main.go\nline of a long file\n"}, absent: []string{long[:8<<10]}},
		{name: "very many files", files: many, want: []string{"and 2", " more\n"}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			f := newOverviewFixture(tt.files)
			f.values.stored = []secrets.Received{{Label: secrets.Label{ID: uuid.New(), Name: "TOKEN"}, Value: []byte(token)}}
			if _, err := f.refresh(t, f.due(code.OverviewLook{})); err != nil || len(f.asker.prompts) != 1 {
				t.Fatalf("asked %d times, %v; want once", len(f.asker.prompts), err)
			}
			wantDigest(t, f.asker.prompts[0], append(tt.want, tt.order...), tt.absent)
			if at := places(f.asker.prompts[0], tt.order); !slices.IsSorted(at) {
				t.Errorf("the files stand at %v, want them in order in %q", at, f.asker.prompts[0])
			}
		})
	}
}

// wantDigest fails t unless digest fits its limit and holds every one of want and none of absent.
func wantDigest(t *testing.T, digest string, want, absent []string) {
	t.Helper()
	if len(digest) > code.MaxOverviewDigest {
		t.Errorf("the model read %d bytes, want at most %d", len(digest), code.MaxOverviewDigest)
	}
	for _, part := range want {
		if !strings.Contains(digest, part) {
			t.Errorf("the model read %q, want %q in it", digest[:min(len(digest), 2000)], part)
		}
	}
	for _, part := range absent {
		if strings.Contains(digest, part) {
			t.Errorf("the model read %q, want no %q in it", digest[:min(len(digest), 2000)], part)
		}
	}
}

// places is where each of parts begins in digest.
func places(digest string, parts []string) []int {
	out := make([]int, len(parts))
	for i, part := range parts {
		out[i] = strings.Index(digest, part)
	}
	return out
}

func TestWrittenOverview(t *testing.T) {
	text := &code.OverviewText{Markdown: "It launches rockets.", Commit: sha(4), WrittenAt: now}
	failure := &code.OverviewFailure{FailedAt: now.Add(time.Hour), Reason: code.OverviewKeyRefused, Provider: "deepseek"}
	look := func(l code.OverviewLook) *code.OverviewLook { return &l }
	ready := code.OverviewFacts{HasMain: true, WritesOverviews: true, HasModel: true}
	for _, tt := range []struct {
		name     string
		change   func(*code.OverviewFacts)
		manages  bool
		want     code.OverviewState
		wantText bool
		wantWhy  bool
	}{
		{name: "main has no commit", change: func(f *code.OverviewFacts) { f.HasMain = false }, want: code.OverviewNotNeeded},
		{name: "a README", change: func(f *code.OverviewFacts) { f.Look = look(code.OverviewLook{}) }, want: code.OverviewNotNeeded},
		{name: "a README, and turned off", change: func(f *code.OverviewFacts) { f.WritesOverviews, f.Look = false, look(code.OverviewLook{}) }, want: code.OverviewNotNeeded},
		{name: "turned off", change: func(f *code.OverviewFacts) { f.WritesOverviews = false }, want: code.OverviewOff},
		{name: "no model", change: func(f *code.OverviewFacts) { f.HasModel = false }, want: code.OverviewNoModel},
		{name: "no model any more", change: func(f *code.OverviewFacts) {
			f.HasModel, f.Look = false, look(code.OverviewLook{Needed: true, Text: text, Failure: failure})
		}, want: code.OverviewWritten, wantText: true},
		{name: "never looked at", change: func(*code.OverviewFacts) {}, want: code.OverviewWriting},
		{name: "on its way", change: func(f *code.OverviewFacts) { f.Look = look(code.OverviewLook{Needed: true}) }, want: code.OverviewWriting},
		{name: "written", change: func(f *code.OverviewFacts) { f.Look = look(code.OverviewLook{Needed: true, Text: text}) }, want: code.OverviewWritten, wantText: true},
		{name: "the first one failed", change: func(f *code.OverviewFacts) { f.Look = look(code.OverviewLook{Needed: true, Failure: failure}) }, want: code.OverviewFailed},
		{name: "the first one failed, for who may help", change: func(f *code.OverviewFacts) { f.Look = look(code.OverviewLook{Needed: true, Failure: failure}) },
			manages: true, want: code.OverviewFailed, wantWhy: true},
		{name: "a newer one failed", change: func(f *code.OverviewFacts) {
			f.Look = look(code.OverviewLook{Needed: true, Text: text, Failure: failure})
		}, manages: true, want: code.OverviewFailed, wantText: true, wantWhy: true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			f := newFixture()
			facts := ready
			facts.OrgID = f.orgs.Repos[f.repo]
			tt.change(&facts)
			f.store.Overviews.Facts = map[uuid.UUID]code.OverviewFacts{f.repo: facts}
			if tt.manages {
				f.orgs.Grant(f.max.ID, auth.RoleOwner, auth.ScopeOrganization, facts.OrgID)
			}
			got, err := f.service.WrittenOverview(t.Context(), f.max, f.repo)
			if err != nil {
				t.Fatal(err)
			}
			want := code.WrittenOverview{State: tt.want}
			if tt.wantText {
				want.Text, want.HTML, want.Commit, want.WrittenAt = text.Markdown, got.HTML, text.Commit, text.WrittenAt
			}
			if tt.wantWhy {
				want.Failure = failure
			}
			if diff := cmp.Diff(want, got); diff != "" || (got.HTML != "") != tt.wantText {
				t.Errorf("WrittenOverview() (-want +got):\n%s", diff)
			}
		})
	}
}

// TestWrittenOverviewHidden checks that whoever doesn't read the repository doesn't learn of its overview.
func TestWrittenOverviewHidden(t *testing.T) {
	f := newFixture()
	f.store.Overviews.Facts = map[uuid.UUID]code.OverviewFacts{f.repo: {HasMain: true, WritesOverviews: true}}
	if _, err := f.service.WrittenOverview(t.Context(), f.nia, f.repo); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("a stranger got %v, want ErrNotFound", err)
	}
}

// TestWrittenOverviewVisited checks that a visitor of a public repository reads the overview that is public, and
// otherwise learns nothing of why there is none.
func TestWrittenOverviewVisited(t *testing.T) {
	text := &code.OverviewText{Markdown: "It launches rockets.", Commit: sha(4), WrittenAt: now}
	failed := code.OverviewFacts{HasMain: true, WritesOverviews: true, HasModel: true,
		Look: &code.OverviewLook{Needed: true, Text: text, Failure: &code.OverviewFailure{FailedAt: now, Reason: code.OverviewKeyRefused, Provider: "deepseek"}}}
	for _, tt := range []struct {
		name   string
		public *code.OverviewText
		want   code.WrittenOverview
	}{
		{name: "one that was searched", public: text, want: code.WrittenOverview{State: code.OverviewWritten, Text: text.Markdown, Commit: text.Commit, WrittenAt: now}},
		{name: "none that was", want: code.WrittenOverview{State: code.OverviewUnavailable}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			f := publicFixture()
			f.store.Overviews.Facts = map[uuid.UUID]code.OverviewFacts{f.repo: failed}
			f.store.Overviews.Public = map[uuid.UUID]*code.OverviewText{f.repo: tt.public}
			got, err := f.service.WrittenOverview(auth.AsVisitor(t.Context()), anonymous, f.repo)
			if err != nil {
				t.Fatal(err)
			}
			if (got.HTML != "") != (tt.public != nil) {
				t.Errorf("HTML = %q", got.HTML)
			}
			got.HTML = ""
			if diff := cmp.Diff(tt.want, got); diff != "" {
				t.Errorf("WrittenOverview() (-want +got):\n%s", diff)
			}
		})
	}
}

package chats

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// Mention is a message of an issue's, a branch's or a delivery's activity that mentions a principal, who hasn't opened
// it: Today tells them of it.
type Mention struct {
	// Message is the message, with its URL and its author. Its body is the line that mentions the principal alone.
	Message Message
	// Subject is what the message is on.
	Subject Subject
	// IssueTitle is the title of the issue it is on, BranchNumber the number of the branch, and TargetName the name of the
	// target that the delivery delivers to, such as production.
	IssueTitle   string
	BranchNumber int32
	TargetName   string
	// At is when the message, or an edit of it, mentioned them.
	At time.Time
}

// Mentions are a principal's mentions that they haven't opened: how many, and the latest of them.
type Mentions struct {
	Count    int64
	Mentions []Mention
}

// mentionsListed is the most mentions Mentions lists, and maxMentionLine the most characters of a message it shows.
const (
	mentionsListed = 50
	maxMentionLine = 1000
)

// mentionedIDs are whom a message that says body in the subject's chat tells that it mentions them: nobody in a private
// conversation.
func (s *Service) mentionedIDs(ctx context.Context, subj Subject, body string) ([]uuid.UUID, error) {
	if s.markdown == nil || subj.Private() {
		return nil, nil
	}
	ids, err := s.markdown.MentionedIDs(ctx, []byte(body), subj.OrgID)
	if err != nil {
		return nil, fmt.Errorf("finding whom the message mentions: %w", err)
	}
	return ids, nil
}

// Mentions lists the organization's messages that mention v and that v hasn't opened, the latest first. It checks what v
// reads each time: a message for others, or on an issue, a branch or a delivery that v no longer reads, isn't among
// them. It takes org.read. Today shows them.
func (s *Service) Mentions(ctx context.Context, v Viewer, orgID uuid.UUID) (Mentions, error) {
	ctx, span := tracer.Start(ctx, "chats.Service.Mentions")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()))
	permissions, err := s.membership(ctx, v, orgID)
	if err != nil {
		return Mentions{}, recordFailure(span, "listing the mentions", err)
	}
	repoIDs, err := s.authz.Repositories(ctx, v.ID, orgID, repos.PermRead)
	if err != nil {
		return Mentions{}, recordFailure(span, "listing the mentions", fmt.Errorf("listing the repositories the viewer reads: %w", err))
	}
	var issueScopeIDs []uuid.UUID // nil is every issue
	if !slices.Contains(permissions, permIssueRead) {
		if issueScopeIDs, err = s.authz.IssueScopes(ctx, v.ID, orgID, permIssueRead); err != nil {
			return Mentions{}, recordFailure(span, "listing the mentions", fmt.Errorf("listing the scopes whose issues the viewer reads: %w", err))
		}
		issueScopeIDs = append([]uuid.UUID{}, issueScopeIDs...)
	}
	mentions, err := s.store.UnopenedMentions(ctx, v.ID, orgID, issueScopeIDs, repoIDs, mentionsListed)
	if err != nil {
		return Mentions{}, recordFailure(span, "listing the mentions", err)
	}
	named := namesUsername(v.Username)
	for i := range mentions.Mentions {
		m := &mentions.Mentions[i]
		m.Message.URL = s.consoleURL + "/" + m.Subject.MessagePath(m.Message)
		m.Message.Body = mentionLine(m.Message.Body, named)
	}
	return mentions, nil
}

// OpenMention takes the mention of v in a message of the organization off v's Mentions, once v opened the message.
// Opening it again, or a message that doesn't mention v, changes nothing. It takes org.read.
func (s *Service) OpenMention(ctx context.Context, v Viewer, orgID, messageID uuid.UUID) error {
	ctx, span := tracer.Start(ctx, "chats.Service.OpenMention")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()), attribute.String("cobranch.chat.message.id", messageID.String()))
	if _, err := s.membership(ctx, v, orgID); err != nil {
		return recordFailure(span, "opening the mention", err)
	}
	return recordFailure(span, "opening the mention", s.store.OpenMention(ctx, v.ID, orgID, messageID))
}

// membership is what v holds at the organization, which v reads, or repos.ErrNotFound.
func (s *Service) membership(ctx context.Context, v Viewer, orgID uuid.UUID) ([]string, error) {
	permissions, err := s.authz.Holds(ctx, v.ID, auth.ScopeOrganization, orgID)
	switch {
	case err != nil:
		return nil, fmt.Errorf("reading the viewer's permissions: %w", err)
	case !slices.Contains(permissions, orgs.PermRead):
		return nil, repos.ErrNotFound
	}
	return permissions, nil
}

// codeSpan matches inline code in a line of Markdown, which mentions nobody.
var codeSpan = regexp.MustCompile("`[^`]*`")

// namesUsername matches a line that mentions username: @ and the username, in any case, as a word of its own, as the
// Renderer finds a mention. A longer username, an email's address, a path and a host mention somebody else, or nobody.
func namesUsername(username string) *regexp.Regexp {
	return regexp.MustCompile(`(?i)(?:^|[^\w@./+=-])@` + regexp.QuoteMeta(username) + `(?:$|[^\w@/.-]|\.(?:$|[^\w@/+=-]))`)
}

// mentionLine is the first line of body that named matches (namesUsername), its first characters, or the first that says
// anything, for a mention by a username they no longer hold.
func mentionLine(body string, named *regexp.Regexp) string {
	lines := slices.DeleteFunc(strings.Split(body, "\n"), func(line string) bool { return strings.TrimSpace(line) == "" })
	if len(lines) == 0 {
		return ""
	}
	at := slices.IndexFunc(lines, func(line string) bool { return named.MatchString(codeSpan.ReplaceAllString(line, "")) })
	line := []rune(strings.TrimSpace(lines[max(at, 0)]))
	return string(line[:min(len(line), maxMentionLine)])
}

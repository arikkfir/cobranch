package demo

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/mirrors"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/secrets"
	"cobranch.dev/internal/services/webhooks"
)

// checklist is the packing checklist Theo keeps, and packingFlow the drawing of a box's way through the bench.
const (
	checklist = "# The bench on a Monday\n\n- [x] Labels in the printer\n- [x] Scales at zero\n- [ ] Stone fruit out of the cold by seven\n"

	packingFlow = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 120" role="img" aria-label="Order, pick, pack, ship">
  <g fill="none" stroke="#5b7553" stroke-width="2"><path d="M110 60h30M230 60h30M350 60h30"/>
  <rect x="10" y="35" width="100" height="50" rx="8"/><rect x="140" y="35" width="90" height="50" rx="8"/>
  <rect x="260" y="35" width="90" height="50" rx="8"/><rect x="380" y="35" width="90" height="50" rx="8"/></g>
  <g font-family="system-ui" font-size="15" text-anchor="middle" fill="#5b7553"><text x="60" y="65">Order</text>
  <text x="185" y="65">Pick</text><text x="305" y="65">Pack</text><text x="425" y="65">Ship</text></g>
</svg>
`

	shopFronts = `<!doctype html>
<html lang="en">
<title>The shop's front, three ways</title>
<style>
  body { margin: 0; padding: 32px; font: 16px/1.5 system-ui; color: #26331f; background: #f7f5ee; }
  main { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
  section { padding: 20px; border-radius: 12px; background: #fff; }
  h2 { margin: 0 0 8px; font-size: 18px; }
</style>
<h1>The shop's front, three ways</h1>
<main>
  <section><h2>The box first</h2>This week's box, its price and one button.</section>
  <section><h2>The season first</h2>What is ripe now, then the boxes that hold it.</section>
  <section><h2>The last order first</h2>The box you took last time, one press away.</section>
</main>
</html>
`
	decemberBoxes = "# What December's boxes earned\n\n| Box | Sold | Left after fruit and van |\n| --- | --- | --- |\n| Small | 214 | 3.10 a box |\n| Large | 96 | 7.45 a box |\n"
	vanCosts      = "# What the van costs a box\n\nA full van costs each box 1.80, and a half-empty one 3.55.\n"
)

// writeThingsDown has people keep artifacts, talk, and hold credentials, their own and an app's.
func (s *story) writeThingsDown(ctx context.Context) error {
	for _, write := range []func(ctx context.Context) error{s.keepArtifacts, s.talk, s.planNextWeek, s.holdCredentials, s.connectPlanner} {
		if err := write(ctx); err != nil {
			return err
		}
		if err := s.pass(ctx, 45*time.Minute); err != nil {
			return err
		}
	}
	return nil
}

// keepArtifacts keeps a document with two versions in the handbook, which an issue shows too, and three of Rosa's, who
// shares hers with Theo: a drawing for the organization, a page for the storefront's readers and a report of her own. Ines
// has Rosa know that her report exists, without opening it.
func (s *story) keepArtifacts(ctx context.Context) error {
	author := *s.people[theo]
	list, _, err := s.artifacts.Create(author.calling(ctx), author.User, s.org.ID, s.handbook.ID, artifacts.Input{Title: "The bench on a Monday", Kind: artifacts.KindDocument,
		Summary: "What is ready before the first box is packed", RepositoryAccess: artifacts.ReachEdit, OrganizationAccess: artifacts.ReachView,
		MediaType: artifacts.MediaMarkdown, Body: checklist})
	if err != nil {
		return fmt.Errorf("keeping the checklist: %w", err)
	}
	if err := s.pass(ctx, 3*time.Hour); err != nil {
		return err
	}
	if _, _, _, err := s.artifacts.AddVersion(author.calling(ctx), author.User, s.org.ID, list.ID, artifacts.AnyVersion, artifacts.VersionInput{MediaType: artifacts.MediaMarkdown,
		Body: checklist + "- [ ] Cards for the gift notes, four lines each\n", Note: "Gift notes need their cards"}); err != nil {
		return fmt.Errorf("adding to the checklist: %w", err)
	}
	if _, err := s.issues.Attach(author.calling(ctx), author.User, s.org.ID, notesNumber, list.ID, new(true)); err != nil {
		return fmt.Errorf("showing the checklist on the issue: %w", err)
	}
	owner, member := *s.people[rosa], *s.people[ines]
	for _, kept := range []struct {
		by     actor
		repoID uuid.UUID
		artifacts.Input
	}{
		{owner, uuid.Nil, artifacts.Input{Title: "From order to door", Kind: artifacts.KindDiagram, Summary: "Where a box is between the order and the van",
			OrganizationAccess: artifacts.ReachView, MediaType: artifacts.MediaSVG, Body: packingFlow}},
		{owner, s.storefront.ID, artifacts.Input{Title: "The shop's front, three ways", Kind: artifacts.KindPage, Summary: "The box first, the season first, or the last order first",
			RepositoryAccess: artifacts.ReachView, MediaType: artifacts.MediaHTML, Body: shopFronts}},
		{owner, uuid.Nil, artifacts.Input{Title: "What December's boxes earned", Kind: artifacts.KindReport, Summary: "By size, after the fruit and the van",
			MediaType: artifacts.MediaMarkdown, Body: decemberBoxes}},
		{member, uuid.Nil, artifacts.Input{Title: "What the van costs a box", Kind: artifacts.KindReport, Summary: "Full, and half empty", MediaType: artifacts.MediaMarkdown, Body: vanCosts}},
	} {
		if _, _, err := s.artifacts.Create(kept.by.calling(ctx), kept.by.User, s.org.ID, kept.repoID, kept.Input); err != nil {
			return fmt.Errorf("keeping %q: %w", kept.Title, err)
		}
	}
	if err := s.artifacts.ShareMine(member.calling(ctx), member.User, owner.ID, artifacts.RoleLister); err != nil {
		return fmt.Errorf("having Rosa know of Ines's artifacts: %w", err)
	}
	return wrap("having Theo read all of Rosa's artifacts", s.artifacts.ShareMine(owner.calling(ctx), owner.User, author.ID, artifacts.RoleViewer))
}

// talk has Rosa ask the agents in each conversation of her own: about the organization, about the storefront, and with
// Builder.
func (s *story) talk(ctx context.Context) error {
	linkChecker, err := s.repositoryAgent(ctx)
	if err != nil {
		return err
	}
	for _, asked := range []struct {
		conversation     func(ctx context.Context, v chats.Viewer) (chats.Subject, error)
		agentID          uuid.UUID
		question, answer string
	}{
		{func(ctx context.Context, v chats.Viewer) (chats.Subject, error) {
			return s.chats.Organization(ctx, v, s.org.ID)
		}, s.builder,
			"What is left before customers find their last box?", "The orders are kept in the browser on my branch, which passes and waits for you to merge it. The page doesn't list them yet: that is my next commit."},
		{func(ctx context.Context, v chats.Viewer) (chats.Subject, error) {
			return s.chats.Repository(ctx, v, s.org.ID, s.storefront.ID)
		}, linkChecker, "Does every link of the page and the README lead somewhere?",
			"Yes. `index.html` links its stylesheet and its script, which are both there, and the README's table names only files that exist."},
		{func(ctx context.Context, v chats.Viewer) (chats.Subject, error) {
			return s.chats.Agent(ctx, v, s.org.ID, s.builder)
		}, s.builder,
			"Why the browser's storage, and not a cookie?", "A cookie travels with every request and holds four kilobytes, about twenty orders. The storage stays in the browser and holds five megabytes."},
	} {
		if err := s.ask(ctx, asked.conversation, asked.agentID, asked.question, asked.answer); err != nil {
			return err
		}
	}
	return nil
}

// repositoryAgent finds the agent that the storefront's cobranch.yaml declares.
func (s *story) repositoryAgent(ctx context.Context) (uuid.UUID, error) {
	all, err := s.agents.Agents(ctx, s.people[rosa].User, s.org.ID)
	if err != nil {
		return uuid.Nil, fmt.Errorf("listing the agents: %w", err)
	}
	i := slices.IndexFunc(all, func(a agents.Agent) bool { return a.RepoID == s.storefront.ID })
	if i < 0 {
		return uuid.Nil, errors.New("the storefront declares no agent")
	}
	return all[i].ID, nil
}

// ask has Rosa ask the agent of agentID question in a conversation, and the agent's task answer it.
func (s *story) ask(ctx context.Context, conversation func(ctx context.Context, v chats.Viewer) (chats.Subject, error), agentID uuid.UUID, question, answer string) error {
	asker := *s.people[rosa]
	subject, err := conversation(asker.calling(ctx), asker.User)
	if err != nil {
		return fmt.Errorf("finding the conversation: %w", err)
	}
	thread, err := s.chats.StartThread(asker.calling(ctx), asker.User, subject, chats.ThreadInput{Body: question, Ask: agentID})
	if err != nil {
		return fmt.Errorf("asking an agent: %w", err)
	}
	w, err := s.startShift(ctx, agentID)
	if err != nil {
		return err
	}
	if err := s.turn(ctx, w, answer); err != nil {
		return err
	}
	if _, err := s.chats.Post(w.calling(ctx), w.User, subject, thread.ID, chats.MessageInput{Body: answer}); err != nil {
		return fmt.Errorf("answering: %w", err)
	}
	return s.endShift(ctx, w, "Answered.")
}

// planNextWeek files what comes next, comments on it, and shares a view of it.
func (s *story) planNextWeek(ctx context.Context) error {
	packer := *s.people[ines]
	number, err := s.file(ctx, ines, issues.Input{Kind: issues.KindIssue, Title: "Labels print twice when the printer wakes up", Status: issues.StatusBlocked, Priority: issues.PriorityHigh,
		Estimate: issues.EstimateS, AssigneeID: s.people[theo].ID, RepositoryID: s.handbook.ID, Description: "The first label of the morning comes out twice, and the second one ends up on another box."}, "bug", "packing")
	if err != nil {
		return err
	}
	if err := s.comment(ctx, *s.people[theo], number, "The printer's maker has a fix for the driver, due next week. Until then: throw the first one away."); err != nil {
		return err
	}
	if _, err := s.file(ctx, theo, issues.Input{Kind: issues.KindIssue, Title: "The handbook says how to pack a box over 12 kg", Status: issues.StatusTodo, Priority: issues.PriorityLow,
		AssigneeID: s.people[rosa].ID, RepositoryID: s.handbook.ID, Description: "Three boxes, or two and a call to the customer? The bench decides differently every day."}, "packing"); err != nil {
		return err
	}
	view, err := s.issues.CreateView(packer.calling(ctx), packer.User, s.org.ID, issues.ViewInput{Name: "At the bench", Shared: true, Definition: issues.Definition{
		Filter: issues.Filter{Match: issues.MatchAll, Conditions: []issues.Condition{{Property: issues.PropertyLabels, Operator: issues.OperatorIs, Values: []string{s.labels["packing"].String()}}}},
		Sort:   []issues.SortKey{{Property: issues.PropertyPriority, Descending: true}}}})
	if err != nil {
		return fmt.Errorf("saving a view: %w", err)
	}
	owner := *s.people[rosa]
	_, err = s.issues.Pin(owner.calling(ctx), owner.User, s.org.ID, view.ID.String())
	return wrap("pinning the view", err)
}

// holdCredentials has Rosa make an API key for the organization, and a token and an SSH key of her own.
func (s *story) holdCredentials(ctx context.Context) error {
	owner := *s.people[rosa]
	if _, _, err := s.orgs.CreateAPIKey(ctx, owner.User, s.org.ID, orgs.APIKeyInput{Name: "Label printer", RoleIDs: []uuid.UUID{auth.RoleOrgAutomation},
		Expiry: orgs.Expiry{At: s.clock.at.Add(days(90))}}); err != nil {
		return fmt.Errorf("making an API key: %w", err)
	}
	if _, _, err := s.sessions.CreateToken(ctx, owner.auth, auth.TokenInput{Name: "Order export", Permissions: []string{"org.read", "issues.read"},
		ExpiresAt: s.clock.at.Add(days(30))}); err != nil {
		return fmt.Errorf("making a token: %w", err)
	}
	// Nobody holds the private half: it was thrown away as the pair was made.
	_, err := s.sessions.AddSSHKey(ctx, owner.auth, auth.SSHKeyInput{Name: "Rosa's laptop", PublicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKZSSliZJA2aaF3e+U74F5uORdiZvXBMq7FceoANQseR"})
	return wrap("adding an SSH key", err)
}

// leaveThingsOpen leaves what waits for someone, an invitation and a request to join, and what a worker looks at with
// nothing to do there: a mirror that is paused, icons that are picked, and webhooks that nothing was posted to.
func (s *story) leaveThingsOpen(ctx context.Context) error {
	for _, leave := range []func(ctx context.Context) error{s.askToJoin, s.pauseMirror, s.pickIcons} {
		if err := leave(ctx); err != nil {
			return err
		}
	}
	for repoID, in := range map[uuid.UUID]webhooks.Input{
		uuid.Nil:        {URL: "https://hooks.example.com/orchard", Events: []webhooks.Kind{webhooks.KindDeliveryEnded, webhooks.KindIssueChanged}, BodyFormat: webhooks.BodyEvent},
		s.storefront.ID: {URL: "https://hooks.example.com/orchard/storefront", Events: []webhooks.Kind{webhooks.KindReviewSubmitted}, BodyFormat: webhooks.BodyEvent},
	} {
		if _, err := s.webhooks.Create(ctx, s.people[rosa].User, s.org.ID, repoID, in); err != nil {
			return fmt.Errorf("adding a webhook to %s: %w", in.URL, err)
		}
	}
	return nil
}

// askToJoin has Rosa invite someone who hasn't answered, and Sam ask to join.
func (s *story) askToJoin(ctx context.Context) error {
	owner := *s.people[rosa]
	if _, err := s.orgs.Invite(ctx, owner.User, s.org.ID, "noor@orchard.example", auth.RoleMember); err != nil {
		return fmt.Errorf("inviting Noor: %w", err)
	}
	if err := s.signUp(ctx, sam, "Sam Sato"); err != nil {
		return err
	}
	if _, err := s.orgs.RequestToJoin(ctx, s.people[sam].User, s.org.Slug, "I start at the bench on Monday."); err != nil {
		return fmt.Errorf("asking to join: %w", err)
	}
	return nil
}

// pauseMirror has Rosa mirror the storefront to another host, and pause the mirror before anything reaches that host.
func (s *story) pauseMirror(ctx context.Context) error {
	owner := s.people[rosa].User
	password, err := s.secrets.Create(ctx, owner, s.org.ID, s.storefront.ID, secrets.Input{Name: "mirror-password", Value: "a demo, which reaches no other host"})
	if err != nil {
		return fmt.Errorf("keeping the mirror's password: %w", err)
	}
	mirror, err := s.mirrors.Create(ctx, owner, s.org.ID, s.storefront.ID, mirrors.Input{URL: "https://git.example.com/orchard/storefront.git", Username: "orchard",
		SecretID: password.ID, Visibility: mirrors.VisibilityPrivate, OnDrift: mirrors.OnDriftPause})
	if err != nil {
		return fmt.Errorf("adding a mirror: %w", err)
	}
	_, err = s.mirrors.Change(ctx, owner, s.org.ID, s.storefront.ID, mirror.ID, mirrors.AnyVersion, mirrors.Patch{State: new(mirrors.StatePaused)})
	return wrap("pausing the mirror", err)
}

// pickIcons picks the repositories' icons, as the organization's model would have.
func (s *story) pickIcons(ctx context.Context) error {
	for repoID, icon := range map[uuid.UUID]string{s.storefront.ID: "shopping-cart", s.handbook.ID: "book-open"} {
		main, err := s.code.Branch(ctx, s.people[rosa].User, repoID, mainBranch)
		if err != nil {
			return fmt.Errorf("finding the head of main: %w", err)
		}
		if err := s.icons.SetIcon(ctx, s.org.ID, repoID, code.IconFound{Commit: main.Head, Icon: icon}); err != nil {
			return fmt.Errorf("setting an icon: %w", err)
		}
	}
	return nil
}

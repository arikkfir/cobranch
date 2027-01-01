package demo

import (
	"context"
	"fmt"
	"net/url"
	"sync"
	"time"

	"github.com/google/uuid"
	gocloudblob "gocloud.dev/blob"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// clock is the story's time, which the services that keep their own read from it.
type clock struct{ at time.Time }

func (c *clock) now() time.Time { return c.at }

// story is the demo data being told: who and what it made so far, which later chapters go on from.
type story struct {
	services
	stores
	bucket   *gocloudblob.Bucket
	clock    *clock
	seededAt time.Time
	// transaction is held by whoever works in the story's transaction, which runs one query at a time: the story, and
	// while it pushes, each request that git makes.
	transaction sync.Mutex
	gitURL      *url.URL
	// dir holds the Git server's files, and a working copy of each repository.
	dir string

	// people are the demo users, by their seed identities' subjects.
	people     map[string]*actor
	org        orgs.Organization
	storefront repos.Repository
	handbook   repos.Repository
	// builder and critic are the organization's agents.
	builder, critic uuid.UUID
	labels          map[repositoryLabel]uuid.UUID
	// tests are the tests the storefront's main holds, which each run of its job test lists.
	tests []string
	// newestTestLog is what the storefront's newest run of test wrote.
	newestTestLog string
	// replicaCount is how many pods the storefront's main asks for.
	replicaCount int
	// logs are the logs of what ended, written last: the object store keeps them outside the transaction, where
	// maintenance deletes those of a repository it doesn't find.
	logs []containerLog
}

// containerLog is what a container of a run, or of a delivery's root, wrote.
type containerLog struct {
	repoID, ownerID uuid.UUID
	container, text string
}

// tell tells the story from its start to now.
func (s *story) tell(ctx context.Context) error {
	s.transaction.Lock()
	defer s.transaction.Unlock()
	for _, chapter := range []struct {
		// ago is when the chapter starts, before the seeding.
		ago   time.Duration
		title string
		tell  func(ctx context.Context) error
	}{
		{days(21), "the organization", s.foundOrganization},
		{days(20), "the repositories", s.pushFirstCommits},
		{days(17), "the basket's totals", s.roundTotals},
		{days(14), "the agents", s.hireAgents},
		{days(11), "the failed delivery", s.runTwoReplicas},
		{days(8), "the epic and its plan", s.planOrderHistory},
		{days(6), "the agent's work", s.buildOrderHistory},
		{days(4), "the archived branch", s.dropDarkMode},
		{days(2), "the open branch", s.writeGiftNotes},
		{days(1), "what people wrote", s.writeThingsDown},
		{5 * time.Hour, "what waits for someone", s.leaveThingsOpen},
	} {
		if err := s.reach(ctx, chapter.ago); err != nil {
			return fmt.Errorf("chapter %s: %w", chapter.title, err)
		}
		if err := chapter.tell(ctx); err != nil {
			return fmt.Errorf("chapter %s: %w", chapter.title, err)
		}
	}
	if err := s.writeLogs(ctx); err != nil {
		return err
	}
	if err := s.pass(ctx, 0); err != nil {
		return err
	}
	return wrap("counting the days of performance again", s.demo.RecountPerformance(ctx, s.org.ID))
}

func days(count int) time.Duration { return time.Duration(count) * 24 * time.Hour }

// pass has what happened since the clock last moved happen then, and moves the clock by d.
func (s *story) pass(ctx context.Context, d time.Duration) error {
	if err := s.demo.Backdate(ctx, s.clock.at); err != nil {
		return fmt.Errorf("dating what happened: %w", err)
	}
	s.clock.at = s.clock.at.Add(d)
	return nil
}

// reach moves the clock to ago before the seeding, and has everyone's session seen then: one that nobody uses for a week
// ends, and signs nobody in.
func (s *story) reach(ctx context.Context, ago time.Duration) error {
	at := s.seededAt.Add(-ago)
	if at.Before(s.clock.at) {
		return fmt.Errorf("the story is at %s already, past %s", s.clock.at, at)
	}
	if err := s.pass(ctx, at.Sub(s.clock.at)); err != nil {
		return err
	}
	for name, person := range s.people {
		seen, err := s.signedIn(ctx, person.token)
		if err != nil {
			return fmt.Errorf("having %s back: %w", name, err)
		}
		*person = seen
	}
	return nil
}

// actor is a person, or an agent at work on a task, with the token that says so.
type actor struct {
	auth.User
	token string
	auth  auth.Authentication
}

// signedIn is whoever token signs in.
func (s *story) signedIn(ctx context.Context, token string) (actor, error) {
	who, err := s.sessions.Authenticate(ctx, token)
	if err != nil {
		return actor{}, fmt.Errorf("authenticating: %w", err)
	}
	return actor{User: who.User, token: token, auth: who}, nil
}

// calling returns ctx as a server has it for a request of a's.
func (a actor) calling(ctx context.Context) context.Context {
	return auth.WithToken(auth.WithViewer(ctx, a.auth), a.token)
}

package postgres

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/delivery"
	"cobranch.dev/internal/services/git"
)

// The stops of branches
// (https://github.com/arikkfir-org/cobranch/blob/main/docs/cobranch/designs/branch-status.mdx, "The six stops"): the
// stores of the code and of the issues read what they follow from with the same few queries, however many branches a list
// holds, and code.StopsOf works them out.

// stopsReader reads what the stops of branches follow from: a scope, or a transaction's queries.
type stopsReader interface {
	BranchStopFacts(ctx context.Context, ids []uuid.UUID) ([]queries.BranchStopFactsRow, error)
	StopEnvironments(ctx context.Context, ids []uuid.UUID) ([]queries.StopEnvironmentsRow, error)
	MainsSettings(ctx context.Context, repoIDs []uuid.UUID) ([]queries.MainsSettingsRow, error)
	StopQueues(ctx context.Context, ids []uuid.UUID) ([]queries.StopQueuesRow, error)
	ReviewTasksAt(ctx context.Context, branchIDs []uuid.UUID) ([]queries.ReviewTasksAtRow, error)
}

// branchStopsOf works out the stops of the branches ids names, live or archived, by ID. The default branch has none. A
// visitor's have neither the queue nor the agent that reads a head, whose tables their role may not read, and a branch
// archived unmerged has none for them: nothing public reaches its head, whose reviews and checks they are.
func branchStopsOf(ctx context.Context, q stopsReader, ids []uuid.UUID) (map[uuid.UUID]*code.BranchStops, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := q.BranchStopFacts(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("reading what the branches' stops follow from: %w", err)
	}
	environments, err := stopEnvironmentsOf(ctx, q, ids)
	if err != nil {
		return nil, err
	}
	visiting := auth.Visiting(ctx)
	closed := closedStopFacts{}
	if !visiting {
		if closed, err = closedStopFactsOf(ctx, q, rows); err != nil {
			return nil, err
		}
	}
	stops := make(map[uuid.UUID]*code.BranchStops, len(rows))
	for _, r := range rows {
		if visiting && r.ArchivedAt != nil && !r.Merged {
			continue
		}
		facts, err := stopFactsOf(r)
		if err != nil {
			return nil, err
		}
		facts.Previews, facts.Followers = environments.of(r)
		if !visiting {
			facts.Reader, facts.Queue = closed.readers[r.ID], &code.QueueFacts{}
			if queue, ok := closed.queues[r.ID]; ok {
				facts.Queue = &queue
			}
		}
		branchStops := code.StopsOf(facts)
		stops[r.ID] = &branchStops
	}
	return stops, nil
}

// withStops sets the stops of each of branches but the default.
func withStops(ctx context.Context, q stopsReader, branches []code.Branch) error {
	ids := make([]uuid.UUID, 0, len(branches))
	for _, b := range branches {
		ids = append(ids, b.ID)
	}
	stops, err := branchStopsOf(ctx, q, ids)
	if err != nil {
		return err
	}
	for i := range branches {
		branches[i].Stops = stops[branches[i].ID]
	}
	return nil
}

// withArchivedStops sets the stops of each of the archived branches.
func (s *CodeStore) withArchivedStops(ctx context.Context, repoID uuid.UUID, list []code.ArchivedBranch) ([]code.ArchivedBranch, error) {
	ids := make([]uuid.UUID, 0, len(list))
	for _, b := range list {
		ids = append(ids, b.ID)
	}
	stops, err := branchStopsOf(ctx, s.db.Of(Repositories, repoID), ids)
	if err != nil {
		return nil, err
	}
	for i := range list {
		list[i].Stops = stops[list[i].ID]
	}
	return list, nil
}

// stopFactsOf is what r says of a branch and of its head.
func stopFactsOf(r queries.BranchStopFactsRow) (code.StopFacts, error) {
	checks, err := checksOf(r.Checks)
	if err != nil {
		return code.StopFacts{}, err
	}
	f := code.StopFacts{Status: code.BranchStatus(orEmpty(r.Status)), Checks: checks, PushedAt: r.UpdatedAt, Head: r.Head, Archived: r.ArchivedAt != nil,
		Merged: r.Merged, DeliveredAt: r.DeliveredAt, DeliveredSomewhere: r.DeliveredSomewhere}
	commitCount := r.Ahead
	if r.Merged {
		commitCount, f.MergedAt = r.MergedCommitCount, r.MergedAt
		if r.MergedBy != nil && r.MergedByName != nil {
			f.MergedBy = &code.Principal{ID: *r.MergedBy, DisplayName: *r.MergedByName, Username: orEmpty(r.MergedByUsername)}
		}
	}
	if commitCount != nil {
		n := int(*commitCount)
		f.CommitCount = &n
	}
	for _, id := range []*uuid.UUID{r.AuthorID, r.PusherID} {
		if id != nil {
			f.Authors = append(f.Authors, *id)
		}
	}
	if err := json.Unmarshal(r.Annotations, &f.Annotations); err != nil {
		return code.StopFacts{}, fmt.Errorf("reading the annotations of branch %s's head: %w", r.Name, err)
	}
	reviews, err := headReviewsOf(r.Reviews)
	if err != nil {
		return code.StopFacts{}, fmt.Errorf("reading the reviews of branch %s's head: %w", r.Name, err)
	}
	f.Reviews = reviews
	return f, nil
}

// headReviewsOf are the reviews of a branch's head that raw, a jsonb_agg of them in the order they were submitted, holds:
// each one's verdict, when it was submitted and who by.
func headReviewsOf(raw []byte) ([]code.Review, error) {
	var rows []struct {
		State    code.ReviewState `json:"state"`
		At       time.Time        `json:"at"`
		ID       uuid.UUID        `json:"id"`
		Kind     auth.Kind        `json:"kind"`
		Name     string           `json:"name"`
		Username *string          `json:"username"`
	}
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil, fmt.Errorf("decoding the reviews: %w", err)
	}
	reviews := make([]code.Review, 0, len(rows))
	for _, r := range rows {
		reviews = append(reviews, code.Review{State: r.State, SubmittedAt: r.At, ReviewerKind: r.Kind,
			Reviewer: &code.Principal{ID: r.ID, DisplayName: r.Name, Username: orEmpty(r.Username)}})
	}
	return reviews, nil
}

// closedStopFacts are what only a member reads of branches, by ID: the agent that reads each one's head, and what the
// merge queue says of it.
type closedStopFacts struct {
	readers map[uuid.UUID]*code.Principal
	queues  map[uuid.UUID]code.QueueFacts
}

// closedStopFactsOf reads the closed facts of those of the branches of rows that may still have some: neither merged nor
// archived.
func closedStopFactsOf(ctx context.Context, q stopsReader, rows []queries.BranchStopFactsRow) (closedStopFacts, error) {
	facts := closedStopFacts{readers: map[uuid.UUID]*code.Principal{}, queues: map[uuid.UUID]code.QueueFacts{}}
	heads := make(map[uuid.UUID]string, len(rows))
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		if r.ArchivedAt == nil && !r.Merged {
			ids, heads[r.ID] = append(ids, r.ID), r.Head
		}
	}
	if len(ids) == 0 {
		return facts, nil
	}
	taskRows, err := q.ReviewTasksAt(ctx, ids)
	if err != nil {
		return closedStopFacts{}, fmt.Errorf("reading the review tasks of the branches' heads: %w", err)
	}
	for id, tasks := range reviewTasksOf(taskRows) {
		if i := slices.IndexFunc(tasks, func(t code.ReviewTask) bool { return t.State == code.ReviewQueued || t.State == code.ReviewRunning }); i >= 0 {
			facts.readers[id] = &tasks[i].Agent
		}
	}
	queueRows, err := q.StopQueues(ctx, ids)
	if err != nil {
		return closedStopFacts{}, fmt.Errorf("reading the branches' places in the merge queue: %w", err)
	}
	for _, r := range queueRows {
		queue, err := queueFactsOf(r, heads[r.ID])
		if err != nil {
			return closedStopFacts{}, err
		}
		facts.queues[r.ID] = queue
	}
	return facts, nil
}

// queueFactsOf are what the merge queue says of the branch of r, whose head is head: an auto-merge that went off at an
// earlier head says nothing of this one.
func queueFactsOf(r queries.StopQueuesRow, head string) (code.QueueFacts, error) {
	queue := code.QueueFacts{AutoMergeOn: r.AutoMergeOn, Position: int(r.Position), Since: r.QueuedAt, Testing: r.Testing}
	if r.AutoMergeEnded == nil || r.AutoMergeOn {
		return queue, nil
	}
	var ended autoMergeEndedJSON
	if err := json.Unmarshal(r.AutoMergeEnded, &ended); err != nil {
		return code.QueueFacts{}, fmt.Errorf("decoding why the auto-merge of branch %s went off: %w", r.ID, err)
	}
	if ended.Head == head && ended.Reason.Refuses() {
		queue.Refused, queue.RefusedMessage = true, ended.Message
	}
	return queue, nil
}

// stopEnvironment is an environment that stops follow from, and while which branch of its name it lived.
type stopEnvironment struct {
	code.EnvironmentFacts
	repoID    uuid.UUID
	branch    string
	createdAt time.Time
	endedAt   *time.Time
}

// stopEnvironments are the environments that the stops of a list of branches follow from.
type stopEnvironments []stopEnvironment

// stopEnvironmentsOf reads the environments of the branches ids names and those that follow main in their repositories,
// each with where it answers.
func stopEnvironmentsOf(ctx context.Context, q stopsReader, ids []uuid.UUID) (stopEnvironments, error) {
	rows, err := q.StopEnvironments(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("reading the environments of the branches: %w", err)
	}
	if len(rows) == 0 {
		return nil, nil
	}
	repoIDs := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		repoIDs = append(repoIDs, r.RepoID)
	}
	mainRows, err := q.MainsSettings(ctx, slices.Compact(repoIDs)) // the rows come by repository
	if err != nil {
		return nil, fmt.Errorf("reading the targets of the branches' environments: %w", err)
	}
	mains := make(map[uuid.UUID]queries.MainsSettingsRow, len(mainRows))
	settings := make(map[uuid.UUID]code.Settings, len(mainRows))
	for _, r := range mainRows {
		mains[r.RepoID] = r
		if r.Settings == nil {
			continue
		}
		var s code.Settings
		if err := json.Unmarshal(r.Settings, &s); err != nil {
			return nil, fmt.Errorf("decoding the settings of main of repository %s: %w", r.RepoID, err)
		}
		settings[r.RepoID] = s
	}
	environments := make(stopEnvironments, 0, len(rows))
	for _, r := range rows {
		e := stopEnvironment{repoID: r.RepoID, branch: r.Branch, createdAt: r.CreatedAt, endedAt: r.DeletedAt, EnvironmentFacts: code.EnvironmentFacts{
			StopEnvironment: code.StopEnvironment{Name: r.TargetName}, Revision: r.Revision, Sync: code.Sync(r.SyncStatus), Health: code.Health(r.Health),
			Paused: r.Paused, Ended: r.DeletedAt != nil || r.Ending}}
		if target, err := delivery.Target(settings[r.RepoID].Delivery, r.TargetName); err == nil { // else its target is gone, and its teardown comes
			at := delivery.Context{Branch: r.Branch, Commit: r.Revision, Repository: mains[r.RepoID].RepoSlug, Organization: mains[r.RepoID].OrgSlug}
			e.URL, _ = delivery.URLFor(target, at, r.Namespace) // a URL that doesn't expand opens nothing
		}
		environments = append(environments, e)
	}
	return environments, nil
}

// of are the environments of the branch of r, which lived while it did under its name, and those that follow main in its
// repository.
func (l stopEnvironments) of(r queries.BranchStopFactsRow) (previews, followers []code.EnvironmentFacts) {
	for _, e := range l {
		switch {
		case e.repoID != r.RepoID:
		case e.branch == git.DefaultBranch:
			if !e.Ended {
				followers = append(followers, e.EnvironmentFacts)
			}
		case e.branch == r.Name && (e.endedAt == nil || e.endedAt.After(r.CreatedAt)) && (r.ArchivedAt == nil || e.createdAt.Before(*r.ArchivedAt)):
			previews = append(previews, e.EnvironmentFacts)
		}
	}
	return previews, followers
}

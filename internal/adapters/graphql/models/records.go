// Package models holds the types of the GraphQL schema: models_gen.go those gqlgen writes, and this file those that also
// carry what their fields resolve from, which the schema doesn't show. It is apart from the resolvers, so that a change
// to one compiles without the generated code.
package models

import (
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/issues"
)

// Branch is one of a repository's live branches as the schema shows it, with the organization and repository it is
// of, from which its issue and environments resolve.
type Branch struct {
	ID string `json:"id"`
	// Number is its running number in the repository, which it keeps for good.
	Number         int                `json:"number"`
	Name           string             `json:"name"`
	Head           string             `json:"head"`
	Commit         *Commit            `json:"commit,omitempty"`
	CreatedAt      time.Time          `json:"createdAt"`
	UpdatedAt      time.Time          `json:"updatedAt"`
	Base           *string            `json:"base,omitempty"`
	Status         *BranchStatus      `json:"status,omitempty"`
	Checks         []*BranchCheck     `json:"checks"`
	Ahead          *int               `json:"ahead,omitempty"`
	Behind         *int               `json:"behind,omitempty"`
	Requirements   *MergeRequirements `json:"requirements,omitempty"`
	Merge          *BranchMerge       `json:"merge,omitempty"`
	SettingsError  *string            `json:"settingsError,omitempty"`
	AIReview       *AIReview          `json:"aiReview,omitempty"`
	ReviewTasks    []*ReviewTask      `json:"reviewTasks"`
	ManualJobs     []string           `json:"manualJobs"`
	ArchivePolicy  *ArchivePolicy     `json:"archivePolicy,omitempty"`
	AutoMerge      *AutoMerge         `json:"autoMerge,omitempty"`
	AutoMergeEnded *AutoMergeEnded    `json:"autoMergeEnded,omitempty"`
	Stops          *BranchStops       `json:"stops,omitempty"`

	// OrgID and RepoID are the organization and the repository it is of, which the schema doesn't show.
	OrgID, RepoID uuid.UUID
}

// ArchivedBranch is one of a repository's archived branches as the schema shows it, with the organization and
// repository it is of, from which its issue resolves.
type ArchivedBranch struct {
	ID string `json:"id"`
	// Number is its running number in the repository, which it keeps for good.
	Number     int           `json:"number"`
	Name       string        `json:"name"`
	Head       string        `json:"head"`
	Commit     *Commit       `json:"commit,omitempty"`
	CreatedAt  time.Time     `json:"createdAt"`
	ArchivedAt time.Time     `json:"archivedAt"`
	ArchivedBy *PrincipalRef `json:"archivedBy,omitempty"`
	Cause      ArchiveCause  `json:"cause"`
	Base       *string       `json:"base,omitempty"`
	AheadCount *int          `json:"aheadCount,omitempty"`
	Merged     bool          `json:"merged"`
	Merge      *BranchMerge  `json:"merge,omitempty"`
	// AutoMergeEnded is why its auto-merge last went off, as it stood when it was archived.
	AutoMergeEnded *AutoMergeEnded `json:"autoMergeEnded,omitempty"`
	Stops          *BranchStops    `json:"stops,omitempty"`

	// OrgID and RepoID are the organization and the repository it is of, which the schema doesn't show.
	OrgID, RepoID uuid.UUID
}

// CommitBranch is the branch that brought a commit as the schema shows it, with the read its issues come with, which the
// commits of one answer share; nil where they come without them.
type CommitBranch struct {
	Number   int    `json:"number"`
	ID       string `json:"id"`
	Name     string `json:"name"`
	Archived bool   `json:"archived"`
	// ReadIssues reads the issues of every branch the answer names, by the branch's ID.
	ReadIssues func() (map[uuid.UUID][]issues.RelatedIssue, error)
}

// Run is one run of a repository's job as the schema shows it, with the repository it is of, from which its logs
// resolve.
type Run struct {
	ID         string        `json:"id"`
	Number     int           `json:"number"`
	Job        *PrincipalRef `json:"job"`
	Sha        string        `json:"sha"`
	Ref        string        `json:"ref"`
	Trigger    *RunTrigger   `json:"trigger"`
	CauseRun   *int          `json:"causeRun,omitempty"`
	Attempt    int           `json:"attempt"`
	RerunOf    *int          `json:"rerunOf,omitempty"`
	Definition *Job          `json:"definition"`
	Candidate  *CandidateRef `json:"candidate,omitempty"`
	TaskNumber *int          `json:"taskNumber,omitempty"`
	// IDTokensIssued and IDTokenAudiences are how many ID tokens it was issued, and for whom.
	IDTokensIssued   int           `json:"idTokensIssued"`
	IDTokenAudiences []string      `json:"idTokenAudiences,omitempty"`
	State            RunState      `json:"state"`
	Reason           string        `json:"reason"`
	StartProblem     *StartProblem `json:"startProblem,omitempty"`
	StartedBy        *PrincipalRef `json:"startedBy,omitempty"`
	CausedBy         *Actor        `json:"causedBy,omitempty"`
	QueuedAt         time.Time     `json:"queuedAt"`
	StartedAt        *time.Time    `json:"startedAt,omitempty"`
	StepsStartedAt   *time.Time    `json:"stepsStartedAt,omitempty"`
	LostPodCount     int           `json:"lostPodCount"`
	EndedAt          *time.Time    `json:"endedAt,omitempty"`
	// Estimate is how its job did over the days Cobranch estimates it from, and Performance how it did over each.
	Estimate    *Performance   `json:"estimate,omitempty"`
	Performance []*Performance `json:"performance,omitempty"`
	Version     int            `json:"version"`

	// RepoID is the repository it is of, which the schema doesn't show.
	RepoID uuid.UUID
}

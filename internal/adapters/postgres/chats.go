package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/repos"
)

// foreignKeyViolation is PostgreSQL's error code for a row that names a row that isn't there.
const foreignKeyViolation = "23503"

// ChatStore keeps the branches' chats (db/migrations/00022_chats.sql), the issues' (00039_issue_chats.sql), the
// private conversations (00048_conversations.sql) and the deliveries' (00202_answers_and_delivery_threads.sql): chats.Store on PostgreSQL, through the queries sqlc generates from
// db/queries. Each change runs in a transaction that acts for its principal, holds the chat's lock, appends the chat's
// event and notifies the servers that listen.
type ChatStore struct {
	db *DB
}

// NewChatStore returns the chats' store on pool's database.
func NewChatStore(pool *pgxpool.Pool) *ChatStore {
	return &ChatStore{db: newDB(pool)}
}

var _ chats.Store = (*ChatStore)(nil)

// chatEvent is the details of a chat's event: the thread it changed and the message, if any; and the message whose
// readers alone read the event, nil for everyone.
type chatEvent struct {
	Thread           uuid.UUID  `json:"thread"`
	Message          *uuid.UUID `json:"message,omitempty"`
	ReadersMessageID *uuid.UUID `json:"-"`
}

// Subject finds a repository's branch by name as a chat's subject: the live one, or else the one of that name deleted
// last; repos.ErrNotFound when no branch had the name (chats.Store).
func (s *ChatStore) Subject(ctx context.Context, repoID uuid.UUID, branch string) (chats.Subject, error) {
	row, err := s.db.Of(Repositories, repoID).ChatSubject(ctx, repoID, branch)
	if errors.Is(err, pgx.ErrNoRows) {
		return chats.Subject{}, repos.ErrNotFound
	}
	if err != nil {
		return chats.Subject{}, fmt.Errorf("finding branch %s: %w", branch, err)
	}
	return chatSubjectOf(row), nil
}

// ArchivedBranch finds one of the repository's archived branches by its ID as a chat's subject, or repos.ErrNotFound
// (chats.Store).
func (s *ChatStore) ArchivedBranch(ctx context.Context, repoID, branchID uuid.UUID) (chats.Subject, error) {
	row, err := s.db.Of(Repositories, repoID).ArchivedChatSubject(ctx, repoID, branchID)
	if errors.Is(err, pgx.ErrNoRows) {
		return chats.Subject{}, repos.ErrNotFound
	}
	if err != nil {
		return chats.Subject{}, fmt.Errorf("finding archived branch %s: %w", branchID, err)
	}
	return chatSubjectOf(queries.ChatSubjectRow(row)), nil
}

// chatSubjectOf is the domain's view of a branch as a chat's subject.
func chatSubjectOf(row queries.ChatSubjectRow) chats.Subject {
	subj := chats.Subject{OrgID: row.OrgID, RepoID: row.RepoID, BranchID: row.ID, Branch: row.Name, Head: row.Head, Archived: row.Archived, OrgSlug: row.OrgSlug,
		RepoSlug: row.RepoSlug}
	if row.HeadAuthorID != nil {
		subj.HeadAuthorID = *row.HeadAuthorID
	}
	if row.HeadPusherID != nil {
		subj.HeadPusherID = *row.HeadPusherID
	}
	return subj
}

// Issue finds one of the organization's issues by number as a chat's subject, or repos.ErrNotFound (chats.Store).
func (s *ChatStore) Issue(ctx context.Context, orgID uuid.UUID, number int) (chats.Subject, error) {
	if number < 1 || number > maxInt32 {
		return chats.Subject{}, repos.ErrNotFound
	}
	row, err := s.db.In(orgID).IssueChatSubject(ctx, orgID, int32(number))
	if errors.Is(err, pgx.ErrNoRows) {
		return chats.Subject{}, repos.ErrNotFound
	}
	if err != nil {
		return chats.Subject{}, fmt.Errorf("finding issue %d: %w", number, err)
	}
	return chats.Subject{OrgID: row.OrgID, IssueID: row.ID, Number: int(row.Number), IssueIdentifier: row.IssueKey + "-" + strconv.Itoa(int(row.Number)),
		IssueRepoID: row.RepoID, OrgSlug: row.OrgSlug}, nil
}

// Delivery finds one of the repository's deliveries by number as a chat's subject, or repos.ErrNotFound (chats.Store).
func (s *ChatStore) Delivery(ctx context.Context, repoID uuid.UUID, number int) (chats.Subject, error) {
	row, err := s.db.Of(Repositories, repoID).DeliveryChatSubject(ctx, repoID, int64(number))
	if errors.Is(err, pgx.ErrNoRows) {
		return chats.Subject{}, repos.ErrNotFound
	}
	if err != nil {
		return chats.Subject{}, fmt.Errorf("finding delivery %d: %w", number, err)
	}
	return chats.Subject{OrgID: row.OrgID, RepoID: row.RepoID, DeliveryID: row.ID, EnvironmentID: row.EnvironmentID, Number: int(row.Number),
		Branch: orEmpty(row.Branch), Head: orEmpty(row.Sha), OrgSlug: row.OrgSlug, RepoSlug: row.RepoSlug}, nil
}

// Conversation finds owner's private conversation about the organization, its repository repoID or with its agent
// agentID as a chat's subject, made or not; repos.ErrNotFound when the organization has no such repository or agent
// (chats.Store).
func (s *ChatStore) Conversation(ctx context.Context, owner, orgID, repoID, agentID uuid.UUID) (chats.Subject, error) {
	subj := chats.Subject{OrgID: orgID, OwnerID: owner, ConversationID: chats.ConversationID(owner, orgID, repoID, agentID)}
	var err error
	switch {
	case repoID != uuid.Nil:
		var row queries.RepositoryConversationSubjectRow
		if row, err = s.db.In(orgID).RepositoryConversationSubject(ctx, git.DefaultBranch, orgID, repoID); err == nil {
			subj.RepoID, subj.OrgSlug, subj.RepoSlug, subj.Branch = row.ID, row.OrgSlug, row.RepoSlug, git.DefaultBranch
			if row.Head != nil {
				subj.Head = *row.Head
			}
		}
	case agentID != uuid.Nil:
		var row queries.AgentConversationSubjectRow
		if row, err = s.db.In(orgID).AgentConversationSubject(ctx, orgID, agentID); err == nil {
			subj.AgentID, subj.AgentName, subj.OrgSlug = row.PrincipalID, row.Name, row.OrgSlug
		}
	default:
		var row queries.OrganizationConversationSubjectRow
		if row, err = s.db.In(orgID).OrganizationConversationSubject(ctx, orgID); err == nil {
			subj.OrgSlug = row.Slug
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return chats.Subject{}, repos.ErrNotFound
	}
	if err != nil {
		return chats.Subject{}, fmt.Errorf("finding the conversation's subject: %w", err)
	}
	return subj, nil
}

// Branch finds a branch by its ID, live or archived, as a chat's subject as it is now, or repos.ErrNotFound
// (chats.Store).
func (s *ChatStore) Branch(ctx context.Context, branchID uuid.UUID) (chats.Subject, error) {
	row, err := s.db.Of(Branches, branchID).BranchChatSubject(ctx, branchID)
	if errors.Is(err, pgx.ErrNoRows) {
		return chats.Subject{}, repos.ErrNotFound
	}
	if err != nil {
		return chats.Subject{}, fmt.Errorf("finding branch %s: %w", branchID, err)
	}
	return chatSubjectOf(queries.ChatSubjectRow(row)), nil
}

// HasCommit reports whether the repository holds a commit (chats.Store).
func (s *ChatStore) HasCommit(ctx context.Context, repoID uuid.UUID, sha string) (bool, error) {
	held, err := s.db.Of(Repositories, repoID).HasCommit(ctx, repoID, sha)
	if err != nil {
		return false, fmt.Errorf("finding commit %s: %w", sha, err)
	}
	return held, nil
}

// Threads lists at most limit of the subject's threads, newest first, from the one before before names, each with its
// messages, and the cursor of the chat's updates, read first (chats.Store).
func (s *ChatStore) Threads(ctx context.Context, subj chats.Subject, before uuid.UUID, limit int) ([]chats.Thread, int64, error) {
	subjectID := subj.ID()
	after, err := s.db.In(subj.OrgID).ChatCursor(ctx, &subjectID)
	if err != nil {
		return nil, 0, fmt.Errorf("reading the chat's cursor: %w", err)
	}
	p := queries.ChatThreadsParams{OrgID: subj.OrgID, SubjectID: subjectID, Lim: int32(limit)} //nolint:gosec // a page is at most chats.MaxPage + 1
	if before != uuid.Nil {
		p.Before = &before
	}
	rows, err := s.db.In(subj.OrgID).ChatThreads(ctx, p)
	if err != nil {
		return nil, 0, fmt.Errorf("listing the threads: %w", err)
	}
	list := make([]chats.Thread, len(rows))
	for i, r := range rows {
		list[i] = chatThreadOf(r.ChatThread, r.Version, r.StarterName, r.StarterUsername, r.ResolverName, r.ResolverUsername, r.ReviewedSha)
	}
	if err := withMessages(ctx, s.db.In(subj.OrgID).Queries, list); err != nil {
		return nil, 0, err
	}
	return list, after, nil
}

// Thread finds one of the subject's threads with its messages, or repos.ErrNotFound (chats.Store).
func (s *ChatStore) Thread(ctx context.Context, subj chats.Subject, id uuid.UUID) (chats.Thread, error) {
	return chatThread(ctx, s.db.In(subj.OrgID).Queries, subj, id)
}

// ThreadAnswered finds one of the subject's threads with the message alone whose readers a reply to messageID starts
// with (chats.Store).
func (s *ChatStore) ThreadAnswered(ctx context.Context, subj chats.Subject, id, messageID uuid.UUID) (chats.Thread, error) {
	q := s.db.In(subj.OrgID).Queries
	threads, err := chatThreads(ctx, q, subj, []uuid.UUID{id})
	if err != nil {
		return chats.Thread{}, err
	}
	t, found := threads[id]
	if !found {
		return chats.Thread{}, repos.ErrNotFound
	}
	if messageID == uuid.Nil {
		messageID = t.ReadersMessageID
	}
	if messageID == uuid.Nil {
		return t, nil
	}
	m, err := chatMessage(ctx, q, subj, messageID)
	switch {
	case errors.Is(err, repos.ErrNotFound), err == nil && m.ThreadID != id:
		return t, nil
	case err != nil:
		return chats.Thread{}, err
	}
	t.Messages = []chats.Message{m}
	return t, nil
}

// ThreadsByID finds those of the subject's threads that ids name, each with its messages (chats.Store).
func (s *ChatStore) ThreadsByID(ctx context.Context, subj chats.Subject, ids []uuid.UUID) ([]chats.Thread, error) {
	threads, err := chatThreads(ctx, s.db.In(subj.OrgID).Queries, subj, ids)
	if err != nil {
		return nil, err
	}
	list := slices.Collect(maps.Values(threads))
	return list, withMessages(ctx, s.db.In(subj.OrgID).Queries, list)
}

// chatThread finds one of the subject's threads with its messages, or repos.ErrNotFound.
func chatThread(ctx context.Context, q *queries.Queries, subj chats.Subject, id uuid.UUID) (chats.Thread, error) {
	threads, err := chatThreads(ctx, q, subj, []uuid.UUID{id})
	if err != nil {
		return chats.Thread{}, err
	}
	t, found := threads[id]
	if !found {
		return chats.Thread{}, repos.ErrNotFound
	}
	list := []chats.Thread{t}
	if err := withMessages(ctx, q, list); err != nil {
		return chats.Thread{}, err
	}
	return list[0], nil
}

// chatThreads finds those of the subject's threads that ids name, without their messages, by ID.
func chatThreads(ctx context.Context, q *queries.Queries, subj chats.Subject, ids []uuid.UUID) (map[uuid.UUID]chats.Thread, error) {
	rows, err := q.ChatThreadsByID(ctx, subj.OrgID, subj.ID(), ids)
	if err != nil {
		return nil, fmt.Errorf("finding the threads: %w", err)
	}
	out := make(map[uuid.UUID]chats.Thread, len(rows))
	for _, r := range rows {
		out[r.ChatThread.ID] = chatThreadOf(r.ChatThread, r.Version, r.StarterName, r.StarterUsername, r.ResolverName, r.ResolverUsername, r.ReviewedSha)
	}
	return out, nil
}

// withMessages fills in the messages of threads, in the order they were posted.
func withMessages(ctx context.Context, q *queries.Queries, threads []chats.Thread) error {
	if len(threads) == 0 {
		return nil
	}
	ids := make([]uuid.UUID, len(threads))
	at := make(map[uuid.UUID]int, len(threads))
	for i, t := range threads {
		ids[i], at[t.ID] = t.ID, i
		threads[i].Messages = []chats.Message{}
	}
	rows, err := q.ChatMessagesOf(ctx, ids)
	if err != nil {
		return fmt.Errorf("listing the messages: %w", err)
	}
	messages := make([]queries.ChatMessage, len(rows))
	for i, r := range rows {
		messages[i] = r.ChatMessage
	}
	around, err := chatNames(ctx, q, messages)
	if err != nil {
		return err
	}
	for _, r := range rows {
		i := at[r.ChatMessage.ThreadID]
		threads[i].Messages = append(threads[i].Messages, chatMessageOf(queries.ChatMessagesByIDRow(r), around, threads[i].Anchor != nil))
	}
	return nil
}

// messageNames is what messages name besides their authors: the tasks they came from and asked for, by ID, and who alone
// reads those for some, by the message that names their readers.
type messageNames struct {
	tasks   map[uuid.UUID]queries.ChatTasksRow
	readers map[uuid.UUID][]chats.Principal
}

// chatNames finds what messages name.
func chatNames(ctx context.Context, q *queries.Queries, messages []queries.ChatMessage) (messageNames, error) {
	tasks, err := chatTasks(ctx, q, messages)
	if err != nil {
		return messageNames{}, err
	}
	readers, err := messageReaders(ctx, q, messages)
	return messageNames{tasks: tasks, readers: readers}, err
}

// messageReaders finds who alone reads those of messages that are for some, by the message that names their readers.
func messageReaders(ctx context.Context, q *queries.Queries, messages []queries.ChatMessage) (map[uuid.UUID][]chats.Principal, error) {
	var ids []uuid.UUID
	for _, m := range messages {
		if m.ReadersMessageID != nil && !slices.Contains(ids, *m.ReadersMessageID) {
			ids = append(ids, *m.ReadersMessageID)
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := q.MessageReaders(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("finding the messages' readers: %w", err)
	}
	out := make(map[uuid.UUID][]chats.Principal, len(ids))
	for _, r := range rows {
		out[r.MessageID] = append(out[r.MessageID], chats.Principal{ID: r.ReaderID, DisplayName: r.DisplayName, Username: orEmpty(r.Username)})
	}
	return out, nil
}

// chatTasks finds the tasks that messages came from and asked for, by ID: none for a visitor, who reads no agent's
// work, so that their messages name no task.
func chatTasks(ctx context.Context, q *queries.Queries, messages []queries.ChatMessage) (map[uuid.UUID]queries.ChatTasksRow, error) {
	if auth.Visiting(ctx) {
		return nil, nil
	}
	var ids []uuid.UUID
	for _, m := range messages {
		for _, id := range []*uuid.UUID{m.TaskID, m.AskedTaskID} {
			if id != nil {
				ids = append(ids, *id)
			}
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := q.ChatTasks(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("finding the messages' tasks: %w", err)
	}
	out := make(map[uuid.UUID]queries.ChatTasksRow, len(rows))
	for _, r := range rows {
		out[r.ID] = r
	}
	return out, nil
}

// Message finds a message of one of the subject's threads, or repos.ErrNotFound (chats.Store).
func (s *ChatStore) Message(ctx context.Context, subj chats.Subject, id uuid.UUID) (chats.Message, error) {
	return chatMessage(ctx, s.db.In(subj.OrgID).Queries, subj, id)
}

// chatMessage finds a message of one of the subject's threads, or repos.ErrNotFound.
func chatMessage(ctx context.Context, q *queries.Queries, subj chats.Subject, id uuid.UUID) (chats.Message, error) {
	messages, err := chatMessages(ctx, q, subj, []uuid.UUID{id})
	if err != nil {
		return chats.Message{}, err
	}
	m, found := messages[id]
	if !found {
		return chats.Message{}, repos.ErrNotFound
	}
	return m, nil
}

// chatMessages finds those of the messages ids name that are of the subject's threads, by ID.
func chatMessages(ctx context.Context, q *queries.Queries, subj chats.Subject, ids []uuid.UUID) (map[uuid.UUID]chats.Message, error) {
	rows, err := q.ChatMessagesByID(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("finding the messages: %w", err)
	}
	threadIDs := make([]uuid.UUID, 0, len(rows))
	messages := make([]queries.ChatMessage, len(rows))
	for i, r := range rows {
		threadIDs, messages[i] = append(threadIDs, r.ChatMessage.ThreadID), r.ChatMessage
	}
	threads, err := chatThreads(ctx, q, subj, threadIDs)
	if err != nil {
		return nil, err
	}
	around, err := chatNames(ctx, q, messages)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]chats.Message, len(rows))
	for _, r := range rows {
		if t, ours := threads[r.ChatMessage.ThreadID]; ours {
			out[r.ChatMessage.ID] = chatMessageOf(r, around, t.Anchor != nil)
		}
	}
	return out, nil
}

// changeChat runs fn in a transaction that acts for actor and holds the subject's chat, whose branch must still be
// there, live or archived; an issue's or a delivery's is held from deletion meanwhile; either is repos.ErrNotFound once it is gone.
// Unless fn changed nothing, it then appends the chat's event of the kind fn answers, about the thread and the message,
// if any, and notifies the servers that listen.
func (s *ChatStore) changeChat(ctx context.Context, actor uuid.UUID, subj chats.Subject, what string, fn func(ctx context.Context, q *queries.Queries) (chats.UpdateKind, chatEvent, error)) error {
	return s.db.In(subj.OrgID).Transact(ctx, what, actor, func(ctx context.Context, q *queries.Queries) error {
		if err := holdChat(ctx, q, subj); err != nil {
			return err
		}
		kind, e, err := fn(ctx, q)
		if err != nil || kind == "" {
			return err
		}
		return chatChanged(ctx, q, actor, subj, kind, e)
	})
}

// holdChat holds the subject's chat for the rest of q's transaction, whose events then commit in the order of their
// seq, and checks that it takes changes (there).
func holdChat(ctx context.Context, q *queries.Queries, subj chats.Subject) error {
	if err := q.LockChat(ctx, subj.ID().String()); err != nil {
		return fmt.Errorf("locking the chat: %w", err)
	}
	return there(ctx, q, subj)
}

// there checks that the subject's chat takes changes: that its issue, its delivery or its branch, live or archived, is there,
// or its conversation, which it makes the first time, and then holds it from deletion until the transaction ends.
func there(ctx context.Context, q *queries.Queries, subj chats.Subject) error {
	if subj.Private() {
		return holdConversation(ctx, q, subj)
	}
	if subj.OfIssue() {
		if _, err := q.HoldIssue(ctx, subj.IssueID); errors.Is(err, pgx.ErrNoRows) {
			return repos.ErrNotFound
		} else if err != nil {
			return fmt.Errorf("holding the chat's issue: %w", err)
		}
		return nil
	}
	if subj.Kind() == chats.KindDelivery {
		if _, err := q.HoldDelivery(ctx, subj.DeliveryID); errors.Is(err, pgx.ErrNoRows) {
			return repos.ErrNotFound
		} else if err != nil {
			return fmt.Errorf("holding the chat's delivery: %w", err)
		}
		return nil
	}
	if _, err := q.HoldBranch(ctx, subj.BranchID); errors.Is(err, pgx.ErrNoRows) {
		return repos.ErrNotFound
	} else if err != nil {
		return fmt.Errorf("holding the chat's branch: %w", err)
	}
	return nil
}

// holdConversation makes the subject's conversation unless it is there, and holds it from deletion until the
// transaction ends: repos.ErrNotFound once its owner, or what it is about, is gone.
func holdConversation(ctx context.Context, q *queries.Queries, subj chats.Subject) error {
	p := queries.EnsureConversationParams{ID: subj.ConversationID, OrgID: subj.OrgID, OwnerID: subj.OwnerID}
	switch subj.Kind() {
	case chats.KindRepository:
		p.RepoID = &subj.RepoID
	case chats.KindAgent:
		p.AgentID = &subj.AgentID
	}
	var pgErr *pgconn.PgError
	if err := q.EnsureConversation(ctx, p); errors.As(err, &pgErr) && pgErr.Code == foreignKeyViolation {
		return repos.ErrNotFound
	} else if err != nil {
		return fmt.Errorf("making the conversation: %w", err)
	}
	if _, err := q.HoldConversation(ctx, subj.ConversationID); errors.Is(err, pgx.ErrNoRows) {
		return repos.ErrNotFound
	} else if err != nil {
		return fmt.Errorf("holding the conversation: %w", err)
	}
	return nil
}

// chatChanged appends the event of a change of kind to the subject's chat, which holdChat holds, about the thread and
// the message, if any, for the message's or the thread's readers alone when they are for some, and notifies the servers
// that listen once the transaction commits.
func chatChanged(ctx context.Context, q *queries.Queries, actor uuid.UUID, subj chats.Subject, kind chats.UpdateKind, e chatEvent) error {
	details := map[string]any{"repo": subj.RepoID, "thread": e.Thread}
	switch {
	case subj.Private():
		details = map[string]any{"conversation": subj.ConversationID, "thread": e.Thread}
	case subj.OfIssue():
		details = map[string]any{"issue": subj.IssueID, "thread": e.Thread}
	case subj.Kind() == chats.KindDelivery:
		details["delivery"] = subj.DeliveryID
	}
	if e.Message != nil {
		details["message"] = *e.Message
	}
	if err := readersEvent(ctx, q, &subj.OrgID, actor, "chat."+string(kind), subj.ID(), e.ReadersMessageID, details); err != nil {
		return err
	}
	if err := q.NotifyChat(ctx, subj.ID().String()); err != nil {
		return fmt.Errorf("notifying the chat's followers: %w", err)
	}
	return nil
}

// touchThread bumps the version of the thread whose message messageID was posted or changed, so its ETag covers it. A
// message for fewer readers than the thread's leaves the version, which counts it for them alone.
func touchThread(ctx context.Context, q *queries.Queries, messageID uuid.UUID) error {
	if err := q.TouchChatThread(ctx, messageID); err != nil {
		return fmt.Errorf("bumping the version of message %s's thread: %w", messageID, err)
	}
	return nil
}

// StartThread starts the subject's thread id with its first message for by, and answers it and true; or answers the
// thread of id that is there and false, and chats.ErrIDTaken when it isn't the subject's. A thread an agent's task
// starts in its branch's chat, or its issue's, becomes the one the task talks in, when it talks in none yet
// (chats.Store).
func (s *ChatStore) StartThread(ctx context.Context, by chats.Poster, subj chats.Subject, id, messageID uuid.UUID, anchor *chats.Anchor, content chats.MessageContent) (chats.Thread, bool, error) {
	var out chats.Thread
	created := false
	err := s.changeChat(ctx, by.ID, subj, "starting the thread", func(ctx context.Context, q *queries.Queries) (chats.UpdateKind, chatEvent, error) {
		var err error
		if out, err = chatThread(ctx, q, subj, id); !errors.Is(err, repos.ErrNotFound) { // one of its ID is there
			return "", chatEvent{}, err
		}
		if err := insertThread(ctx, q, by, subj, id, messageID, anchor, nil, content); err != nil {
			return "", chatEvent{}, err
		}
		if by.TaskID != uuid.Nil {
			if err := q.SetTaskThread(ctx, by.TaskID, id); err != nil {
				return "", chatEvent{}, fmt.Errorf("making thread %s task %s's: %w", id, by.TaskID, err)
			}
		}
		created = true
		out, err = chatThread(ctx, q, subj, id)
		return chats.ThreadStarted, chatEvent{Thread: id, Message: &messageID, ReadersMessageID: idOrNil(out.ReadersMessageID)}, err
	})
	return out, created, err
}

// insertThread inserts the subject's thread id for by, anchored when anchor is set and a comment of the review
// reviewID names when it is set, with its first message, whose readers are the thread's; chats.ErrIDTaken when a thread or
// a message of its ID is there, and chats.ErrNotReader for a reader who isn't.
func insertThread(ctx context.Context, q *queries.Queries, by chats.Poster, subj chats.Subject, id, messageID uuid.UUID, anchor *chats.Anchor, reviewID *uuid.UUID, content chats.MessageContent) error {
	readersMessageID, err := nameReaders(ctx, q, subj.OrgID, messageID, content.ReaderIDs)
	if err != nil {
		return err
	}
	p := queries.InsertChatThreadParams{ID: id, OrgID: subj.OrgID, RepoID: &subj.RepoID, BranchID: &subj.BranchID, CreatedBy: &by.ID, ReviewID: reviewID,
		ReadersMessageID: readersMessageID}
	switch {
	case subj.Private():
		p.RepoID, p.BranchID, p.ConversationID = nil, nil, &subj.ConversationID
	case subj.OfIssue():
		p.RepoID, p.BranchID, p.IssueID = nil, nil, &subj.IssueID
	case subj.Kind() == chats.KindDelivery:
		p.BranchID, p.DeliveryID = nil, &subj.DeliveryID
	}
	if anchor != nil {
		start, end := int32(anchor.StartLine), int32(anchor.EndLine) //nolint:gosec // lines a file holds fit
		p.Sha, p.Path, p.StartLine, p.EndLine = &anchor.SHA, &anchor.Path, &start, &end
	}
	if _, err := q.InsertChatThread(ctx, p); errors.Is(err, pgx.ErrNoRows) {
		return chats.ErrIDTaken
	} else if err != nil {
		return fmt.Errorf("inserting thread %s: %w", id, err)
	}
	if _, err := q.InsertChatMessage(ctx, queries.InsertChatMessageParams{ID: messageID, ThreadID: id, OrgID: subj.OrgID, AuthorID: &by.ID,
		Body: content.Body, TaskID: taskOf(by), AskedTaskID: idOrNil(by.AskedTaskID), ArtifactID: idOrNil(content.ArtifactID),
		ReadersMessageID: readersMessageID}); errors.Is(err, pgx.ErrNoRows) {
		return chats.ErrIDTaken
	} else if err != nil {
		return fmt.Errorf("inserting message %s: %w", messageID, err)
	}
	return insertMentions(ctx, q, messageID, content.MentionedIDs)
}

// nameReaders names readerIDs as the readers of a message about to be posted, and answers its own ID, or nil for a
// message for everyone, without readers. They are named first, since the policies let its poster write a message for
// some only as one of its readers. Readers of a message that is there are chats.ErrIDTaken, since they are fixed, and
// one who isn't there is chats.ErrNotReader.
func nameReaders(ctx context.Context, q *queries.Queries, orgID, messageID uuid.UUID, readerIDs []uuid.UUID) (*uuid.UUID, error) {
	if len(readerIDs) == 0 {
		return nil, nil
	}
	n, err := q.InsertMessageReaders(ctx, messageID, orgID, readerIDs)
	var pgErr *pgconn.PgError
	switch {
	case errors.As(err, &pgErr) && (pgErr.ConstraintName == "chat_message_readers_fixed" || pgErr.ConstraintName == "chat_message_readers_pkey"):
		return nil, chats.ErrIDTaken
	case err != nil:
		return nil, fmt.Errorf("naming the readers of message %s: %w", messageID, err)
	case n != int64(len(readerIDs)):
		return nil, chats.ErrNotReader
	}
	return &messageID, nil
}

// replyReaders answers the message whose readers readerIDs are, for a message about to be posted to the thread: the one
// of the thread's that names them already, or the new one, which then names them; nil for a message for everyone.
func replyReaders(ctx context.Context, q *queries.Queries, orgID, threadID, messageID uuid.UUID, readerIDs []uuid.UUID) (*uuid.UUID, error) {
	if len(readerIDs) == 0 {
		return nil, nil
	}
	id, err := q.MessageOfReaders(ctx, threadID, readerIDs)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nameReaders(ctx, q, orgID, messageID, readerIDs)
	case err != nil:
		return nil, fmt.Errorf("finding who reads the thread's messages: %w", err)
	}
	return &id, nil
}

// Post posts message id to one of the subject's threads for by, and answers it and true; or answers the message of id
// that is there and false, and chats.ErrIDTaken when it isn't the thread's; chats.ErrNoAnswered when the message it
// answers isn't the thread's (chats.Store).
func (s *ChatStore) Post(ctx context.Context, by chats.Poster, subj chats.Subject, threadID, id uuid.UUID, content chats.MessageContent) (chats.Message, bool, error) {
	var out chats.Message
	created := false
	err := s.changeChat(ctx, by.ID, subj, "posting the message", func(ctx context.Context, q *queries.Queries) (chats.UpdateKind, chatEvent, error) {
		threads, err := chatThreads(ctx, q, subj, []uuid.UUID{threadID})
		if err != nil {
			return "", chatEvent{}, err
		}
		if _, found := threads[threadID]; !found {
			return "", chatEvent{}, repos.ErrNotFound
		}
		if out, err = chatMessage(ctx, q, subj, id); !errors.Is(err, repos.ErrNotFound) { // one of its ID is there
			if err == nil && out.ThreadID != threadID {
				err = chats.ErrIDTaken
			}
			return "", chatEvent{}, err
		}
		if err := answerable(ctx, q, subj, threadID, content.AnsweredMessageID); err != nil {
			return "", chatEvent{}, err
		}
		readersMessageID, err := replyReaders(ctx, q, subj.OrgID, threadID, id, content.ReaderIDs)
		if err != nil {
			return "", chatEvent{}, err
		}
		if err := insertReply(ctx, q, by, subj.OrgID, threadID, id, readersMessageID, content); err != nil {
			return "", chatEvent{}, err
		}
		if err := touchThread(ctx, q, id); err != nil {
			return "", chatEvent{}, err
		}
		created = true
		out, err = chatMessage(ctx, q, subj, id)
		return chats.MessagePosted, chatEvent{Thread: threadID, Message: &id, ReadersMessageID: readersMessageID}, err
	})
	return out, created, err
}

// insertReply inserts message id of by's in the thread, for the readers of message readersMessageID or for everyone, and
// whom it mentions, or answers chats.ErrIDTaken.
func insertReply(ctx context.Context, q *queries.Queries, by chats.Poster, orgID, threadID, id uuid.UUID, readersMessageID *uuid.UUID, content chats.MessageContent) error {
	_, err := q.InsertChatMessage(ctx, queries.InsertChatMessageParams{ID: id, ThreadID: threadID, OrgID: orgID, AuthorID: &by.ID, Body: content.Body,
		TaskID: taskOf(by), AskedTaskID: idOrNil(by.AskedTaskID), ArtifactID: idOrNil(content.ArtifactID), AnsweredMessageID: idOrNil(content.AnsweredMessageID),
		ReadersMessageID: readersMessageID})
	if errors.Is(err, pgx.ErrNoRows) {
		return chats.ErrIDTaken
	}
	if err != nil {
		return fmt.Errorf("inserting message %s: %w", id, err)
	}
	return insertMentions(ctx, q, id, content.MentionedIDs)
}

// answerable reports whether a message of the subject's thread may answer the message id: one of the thread's, deleted
// or not, or none for uuid.Nil; chats.ErrNoAnswered otherwise.
func answerable(ctx context.Context, q *queries.Queries, subj chats.Subject, threadID, id uuid.UUID) error {
	if id == uuid.Nil {
		return nil
	}
	m, err := chatMessage(ctx, q, subj, id)
	if errors.Is(err, repos.ErrNotFound) || err == nil && m.ThreadID != threadID {
		return chats.ErrNoAnswered
	}
	return err
}

// Edit changes the body of a live message of the subject's, and whom it mentions, at version or at any version for chats.AnyVersion, or
// answers chats.ErrChanged, chats.ErrPlan for an agent's plan, or chats.ErrPlanReply for the reply to one (chats.Store).
func (s *ChatStore) Edit(ctx context.Context, actor uuid.UUID, subj chats.Subject, id uuid.UUID, version int64, body string, mentionedIDs []uuid.UUID) (chats.Message, error) {
	var out chats.Message
	err := s.changeChat(ctx, actor, subj, "editing the message", func(ctx context.Context, q *queries.Queries) (chats.UpdateKind, chatEvent, error) {
		if _, err := chatMessage(ctx, q, subj, id); err != nil {
			return "", chatEvent{}, err
		}
		switch isPlan, err := q.IsPlan(ctx, id); {
		case err != nil:
			return "", chatEvent{}, fmt.Errorf("reading whether message %s is a plan: %w", id, err)
		case isPlan:
			return "", chatEvent{}, chats.ErrPlan
		}
		if err := refusePlanReply(ctx, q, id); err != nil {
			return "", chatEvent{}, err
		}
		row, err := q.EditChatMessage(ctx, body, id, version)
		if errors.Is(err, pgx.ErrNoRows) {
			return "", chatEvent{}, chats.ErrChanged
		}
		if err != nil {
			return "", chatEvent{}, fmt.Errorf("editing message %s: %w", id, err)
		}
		if err := changeMentions(ctx, q, id, mentionedIDs); err != nil {
			return "", chatEvent{}, err
		}
		if err := touchThread(ctx, q, id); err != nil {
			return "", chatEvent{}, err
		}
		out, err = chatMessage(ctx, q, subj, id)
		return chats.MessageEdited, chatEvent{Thread: row.ThreadID, Message: &id, ReadersMessageID: row.ReadersMessageID}, err
	})
	return out, err
}

// refusePlanReply answers chats.ErrPlanReply for the message a person answered an agent's plan with, while the agent
// works on the issue.
func refusePlanReply(ctx context.Context, q *queries.Queries, id uuid.UUID) error {
	switch isReply, err := q.IsLivePlanReply(ctx, id); {
	case err != nil:
		return fmt.Errorf("reading whether message %s answers a plan: %w", id, err)
	case isReply:
		return chats.ErrPlanReply
	}
	return nil
}

// Delete deletes a live message of the subject's for actor, at version or at any version for chats.AnyVersion, or
// answers chats.ErrChanged, or chats.ErrPlanReply for the reply to an agent's plan (chats.Store).
func (s *ChatStore) Delete(ctx context.Context, actor uuid.UUID, subj chats.Subject, id uuid.UUID, version int64) error {
	return s.changeChat(ctx, actor, subj, "deleting the message", func(ctx context.Context, q *queries.Queries) (chats.UpdateKind, chatEvent, error) {
		if _, err := chatMessage(ctx, q, subj, id); err != nil {
			return "", chatEvent{}, err
		}
		if err := refusePlanReply(ctx, q, id); err != nil {
			return "", chatEvent{}, err
		}
		row, err := q.DeleteChatMessage(ctx, &actor, id, version)
		if errors.Is(err, pgx.ErrNoRows) {
			return "", chatEvent{}, chats.ErrChanged
		}
		if err != nil {
			return "", chatEvent{}, fmt.Errorf("deleting message %s: %w", id, err)
		}
		if err := changeMentions(ctx, q, id, nil); err != nil {
			return "", chatEvent{}, err
		}
		if err := touchThread(ctx, q, id); err != nil {
			return "", chatEvent{}, err
		}
		return chats.MessageDeleted, chatEvent{Thread: row.ThreadID, Message: &id, ReadersMessageID: row.ReadersMessageID}, nil
	})
}

// Resolve resolves one of the subject's threads for actor, or opens it again, at version or at any version for
// chats.AnyVersion, and answers it with its messages, or chats.ErrChanged (chats.Store).
func (s *ChatStore) Resolve(ctx context.Context, actor uuid.UUID, subj chats.Subject, id uuid.UUID, version int64, resolved bool) (chats.Thread, error) {
	var out chats.Thread
	err := s.changeChat(ctx, actor, subj, "resolving the thread", func(ctx context.Context, q *queries.Queries) (chats.UpdateKind, chatEvent, error) {
		if _, err := chatThread(ctx, q, subj, id); err != nil {
			return "", chatEvent{}, err
		}
		var by *uuid.UUID
		kind := chats.ThreadReopened
		if resolved {
			by, kind = &actor, chats.ThreadResolved
		}
		if _, err := q.ResolveChatThread(ctx, by, id, version); errors.Is(err, pgx.ErrNoRows) {
			return "", chatEvent{}, chats.ErrChanged
		} else if err != nil {
			return "", chatEvent{}, fmt.Errorf("resolving thread %s: %w", id, err)
		}
		if subj.BranchID != uuid.Nil { // an open review comment holds its branch's merge
			if err := restatusCommented(ctx, q, subj.RepoID, subj.BranchID, nil); err != nil {
				return "", chatEvent{}, err
			}
		}
		var err error
		out, err = chatThread(ctx, q, subj, id)
		return kind, chatEvent{Thread: id, ReadersMessageID: idOrNil(out.ReadersMessageID)}, err
	})
	return out, err
}

// Updates lists at most limit of the subject's chat updates after cursor after, in order, each with its thread and
// message as they are now (chats.Store).
func (s *ChatStore) Updates(ctx context.Context, subj chats.Subject, after int64, limit int) ([]chats.Update, error) {
	subjectID := subj.ID()
	events, err := s.db.In(subj.OrgID).ChatEvents(ctx, &subjectID, after, int32(limit)) //nolint:gosec // a read is at most chats.MaxUpdates
	if err != nil {
		return nil, fmt.Errorf("listing the chat's events: %w", err)
	}
	details := make([]chatEvent, len(events))
	var threadIDs, messageIDs []uuid.UUID
	for i, e := range events {
		if err := json.Unmarshal(e.Details, &details[i]); err != nil {
			return nil, fmt.Errorf("reading event %d: %w", e.Seq, err)
		}
		threadIDs = append(threadIDs, details[i].Thread)
		if details[i].Message != nil {
			messageIDs = append(messageIDs, *details[i].Message)
		}
	}
	threads, err := chatThreads(ctx, s.db.In(subj.OrgID).Queries, subj, threadIDs)
	if err != nil {
		return nil, err
	}
	messages, err := chatMessages(ctx, s.db.In(subj.OrgID).Queries, subj, messageIDs)
	if err != nil {
		return nil, err
	}
	out := make([]chats.Update, 0, len(events))
	for i, e := range events {
		u := chats.Update{Cursor: e.Seq, Kind: chats.UpdateKind(e.Kind[len("chat."):]), Thread: threads[details[i].Thread]}
		if id := details[i].Message; id != nil {
			if m, found := messages[*id]; found {
				u.Message = &m
			}
		}
		out = append(out, u)
	}
	return out, nil
}

// chatThreadOf is the domain's view of a chat_threads row, at version as its reader sees it, with the display names and
// usernames of its starter and resolver, and the commit its review reviewed, if any.
func chatThreadOf(t queries.ChatThread, version int64, starter, starterUsername, resolver, resolverUsername, reviewedSHA *string) chats.Thread {
	out := chats.Thread{ID: t.ID, StartedBy: principalOf(t.CreatedBy, starter, starterUsername), CreatedAt: t.CreatedAt, ResolvedAt: t.ResolvedAt,
		ResolvedBy: principalOf(t.ResolvedBy, resolver, resolverUsername), Version: version, ReviewID: t.ReviewID,
		ReadersMessageID: orNil(t.ReadersMessageID)}
	if reviewedSHA != nil {
		out.ReviewedSHA = *reviewedSHA
	}
	if t.Sha != nil && t.Path != nil && t.StartLine != nil && t.EndLine != nil {
		out.Anchor = &chats.Anchor{SHA: *t.Sha, Path: *t.Path, StartLine: int(*t.StartLine), EndLine: int(*t.EndLine)}
	}
	return out
}

// chatMessageOf is the domain's view of a chat_messages row, with the display names of its author and deleter, its
// author's kind, the artifact it names, and from around, its readers, the number of the task it came from and the
// number and agent of the task it asked for; threadAnchored says whether its thread is on lines of a file.
func chatMessageOf(r queries.ChatMessagesByIDRow, around messageNames, threadAnchored bool) chats.Message {
	m := r.ChatMessage
	out := chats.Message{ID: m.ID, ThreadID: m.ThreadID, ThreadAnchored: threadAnchored, Body: m.Body, Author: principalOf(m.AuthorID, r.AuthorName, r.AuthorUsername),
		AuthorKind: auth.Kind(orEmpty(r.AuthorKind)), CreatedAt: m.CreatedAt, EditedAt: m.EditedAt, DeletedAt: m.DeletedAt, DeletedBy: principalOf(m.DeletedBy, r.DeleterName, r.DeleterUsername),
		Artifact: cardOf(m, r.ArtifactTitle, r.ArtifactKind), ReviewID: m.ReviewID, AnsweredMessageID: m.AnsweredMessageID,
		ReadersMessageID: orNil(m.ReadersMessageID), Version: m.Version}
	out.Readers = around.readers[out.ReadersMessageID]
	if m.TaskID != nil {
		if t, found := around.tasks[*m.TaskID]; found {
			out.Task = &chats.TaskRef{ID: t.ID, Number: t.Number}
		}
	}
	if m.AskedTaskID != nil {
		if t, found := around.tasks[*m.AskedTaskID]; found {
			out.Asked = &chats.AskedTask{TaskRef: chats.TaskRef{ID: t.ID, Number: t.Number}, Agent: chats.Principal{ID: t.AgentID, DisplayName: orEmpty(t.AgentName), Username: orEmpty(t.AgentUsername)}}
		}
	}
	return out
}

// cardOf is the artifact a message names, with its title and kind; nil for none, and once it is deleted.
func cardOf(m queries.ChatMessage, title, kind *string) *chats.ArtifactRef {
	if m.ArtifactID == nil || title == nil || kind == nil {
		return nil
	}
	return &chats.ArtifactRef{ID: *m.ArtifactID, OrgID: m.OrgID, Title: *title, Kind: *kind}
}

// Artifact finds an artifact as a card names it, or repos.ErrNotFound (chats.Store).
func (s *ChatStore) Artifact(ctx context.Context, id uuid.UUID) (chats.ArtifactRef, error) {
	a, err := s.db.Of(Artifacts, id).ChatArtifact(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return chats.ArtifactRef{}, repos.ErrNotFound
	}
	if err != nil {
		return chats.ArtifactRef{}, fmt.Errorf("finding artifact %s: %w", id, err)
	}
	return chats.ArtifactRef{ID: a.ID, OrgID: a.OrgID, Title: a.Title, Kind: a.Kind}, nil
}

// taskOf is the task by works, for a chat_messages row; nil for none.
func taskOf(by chats.Poster) *uuid.UUID {
	return idOrNil(by.TaskID)
}

// Transact runs fn in one transaction that acts for actor, which the store's changes and the agents' store's join
// through fn's context (chats.Store).
func (s *ChatStore) Transact(ctx context.Context, actor uuid.UUID, fn func(ctx context.Context) error) error {
	return s.db.Deferred().Transact(ctx, "changing the chat", actor, func(ctx context.Context, _ *queries.Queries) error { return fn(ctx) })
}

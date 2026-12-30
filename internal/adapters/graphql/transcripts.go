package graphql

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/agents"
)

// defaultTranscriptPage is how many entries a read holds unless it asks for another number.
const defaultTranscriptPage = 100

// transcriptEntry is e as GraphQL shows it, its body decoded with its numbers as the harness wrote them.
func transcriptEntry(e agents.Entry) (*models.TranscriptEntry, error) {
	d := json.NewDecoder(bytes.NewReader(e.Body))
	d.UseNumber()
	var body map[string]any
	if err := d.Decode(&body); err != nil {
		return nil, fmt.Errorf("decoding entry %d: %w", e.Seq, err)
	}
	return &models.TranscriptEntry{Seq: e.Seq, Kind: models.TranscriptEntryKind(strings.ToUpper(string(e.Kind))), Body: body, HTML: text(e.HTML), CreatedAt: e.CreatedAt.UTC()}, nil
}

// entryInput is in as the domain takes it.
func entryInput(in models.TranscriptEntryInput) (agents.Entry, error) {
	body, err := json.Marshal(in.Body)
	if err != nil {
		return agents.Entry{}, fmt.Errorf("encoding entry %d: %w", in.Seq, err)
	}
	return agents.Entry{Seq: in.Seq, Kind: agents.EntryKind(strings.ToLower(string(in.Kind))), Body: body}, nil
}

// transcriptEvent is one event of a task's stream as the API shows it.
func transcriptEvent(e agents.TranscriptEvent) (*models.TaskTranscriptEvent, error) {
	out := &models.TaskTranscriptEvent{Kind: models.TaskTranscriptEventKind(strings.ToUpper(string(e.Kind)))}
	switch e.Kind {
	case agents.TranscriptEventState, agents.TranscriptEventEnd:
		out.Task = task(e.Task)
	case agents.TranscriptEventEntries:
		out.Entries = make([]*models.TranscriptEntry, 0, len(e.Entries))
		for _, entry := range e.Entries {
			shown, err := transcriptEntry(entry)
			if err != nil {
				return nil, err
			}
			out.Entries = append(out.Entries, shown)
		}
	default:
		return nil, fmt.Errorf("a task's stream has no event %q", e.Kind)
	}
	return out, nil
}

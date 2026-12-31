package codetest

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
)

// Renderer is a code.DiffRenderer that wraps a document's Markdown in a div that names where it is, so a test tells what
// rendered and at which ref, commit and path. A text mentions each principal of Mentionable whose @username, its key, it
// holds. Fail, when set, fails every render.
type Renderer struct {
	Fail        error
	Mentionable map[string]uuid.UUID
}

// MentionedIDs answers the principals of Mentionable whose @usernames src holds.
func (r *Renderer) MentionedIDs(_ context.Context, src []byte, _ uuid.UUID) ([]uuid.UUID, error) {
	if r.Fail != nil {
		return nil, r.Fail
	}
	var ids []uuid.UUID
	for username, id := range r.Mentionable {
		if strings.Contains(string(src), "@"+username) {
			ids = append(ids, id)
		}
	}
	return ids, nil
}

// Render wraps src in a div whose data-doc is doc's org/repo@ref:commit:path.
func (r *Renderer) Render(_ context.Context, src []byte, doc code.Document) (string, error) {
	if r.Fail != nil {
		return "", r.Fail
	}
	return fmt.Sprintf(`<div data-doc="%s/%s@%s:%s:%s">%s</div>`, doc.Org, doc.Repo, doc.Ref, doc.Commit, doc.Path, src), nil
}

// RenderDiff wraps the two sources in a div whose data-old and data-new are the documents' places, as Render names
// them; the change shows when the sources differ.
func (r *Renderer) RenderDiff(_ context.Context, oldSrc, newSrc []byte, oldDoc, newDoc code.Document) (code.RenderedDiff, error) {
	if r.Fail != nil {
		return code.RenderedDiff{}, r.Fail
	}
	place := func(doc code.Document) string {
		return fmt.Sprintf("%s/%s@%s:%s:%s", doc.Org, doc.Repo, doc.Ref, doc.Commit, doc.Path)
	}
	return code.RenderedDiff{HTML: fmt.Sprintf(`<div data-old="%s" data-new="%s">%s|%s</div>`, place(oldDoc), place(newDoc), oldSrc, newSrc),
		Changed: string(oldSrc) != string(newSrc)}, nil
}

// DiffHTML wraps the two documents in a div, the old one first; the change shows when they differ.
func (r *Renderer) DiffHTML(_ context.Context, oldHTML, newHTML string) (code.RenderedDiff, error) {
	if r.Fail != nil {
		return code.RenderedDiff{}, r.Fail
	}
	return code.RenderedDiff{HTML: fmt.Sprintf("<div>%s|%s</div>", oldHTML, newHTML), Changed: oldHTML != newHTML}, nil
}

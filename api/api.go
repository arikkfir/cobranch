// Package api holds the REST and Admin APIs' contracts, which the REST and MCP servers read their operations from. The
// binary embeds the documents as written rather than in the code generated from them, so that two changes to an API
// merge as their lines do.
package api

import (
	"embed"
	"fmt"
	"io/fs"
	"path"
	"strings"
	"sync"

	"github.com/getkin/kin-openapi/openapi3"
	"go.yaml.in/yaml/v3"
)

//go:embed rest/*.yaml
var restDocuments embed.FS

//go:embed admin.yaml
var adminDocument []byte

// sharedDocument is the document of api/rest/ that holds what the others share, and the only one they refer to.
const sharedDocument = "common.yaml"

// REST is the REST API's contract, the documents of api/rest/ joined, read once: reading it takes a moment.
var REST = sync.OnceValues(func() (*openapi3.T, error) {
	contract, err := join(restDocuments, "rest")
	if err != nil {
		return nil, fmt.Errorf("joining the documents of the REST API: %w", err)
	}
	return load("rest", contract)
})

// Admin is the Admin API's contract, admin.yaml, read once, as REST is.
var Admin = sync.OnceValues(func() (*openapi3.T, error) { return load("admin.yaml", adminDocument) })

// load reads document, the contract named name, with its references resolved.
func load(name string, document []byte) (*openapi3.T, error) {
	contract, err := openapi3.NewLoader().LoadFromData(document)
	if err != nil {
		return nil, fmt.Errorf("reading %s: %w", name, err)
	}
	return contract, nil
}

// document is an OpenAPI document as written: its paths, its components by their kind, and everything beside them.
type document struct {
	Paths      map[string]any            `yaml:"paths"`
	Components map[string]map[string]any `yaml:"components"`
	Rest       map[string]any            `yaml:",inline"`
}

// join returns the documents in dir of files as one: sharedDocument with the paths and the components of all the
// others. A path or a component that two of them hold is an error. It joins what is written rather than what openapi3
// reads, which loses what stands beside a reference to another document, such as a description.
func join(files fs.FS, dir string) ([]byte, error) {
	names, err := fs.Glob(files, dir+"/*.yaml")
	if err != nil {
		return nil, fmt.Errorf("listing the documents of %s: %w", dir, err)
	}
	joined := document{Paths: map[string]any{}, Components: map[string]map[string]any{}}
	for _, name := range names {
		text, err := fs.ReadFile(files, name)
		if err != nil {
			return nil, fmt.Errorf("reading %s: %w", name, err)
		}
		var one document
		if err := yaml.Unmarshal(text, &one); err != nil {
			return nil, fmt.Errorf("parsing %s: %w", name, err)
		}
		if err := joined.add(one); err != nil {
			return nil, fmt.Errorf("adding %s: %w", name, err)
		}
		if path.Base(name) == sharedDocument {
			joined.Rest = one.Rest
		}
	}
	if joined.Rest == nil {
		return nil, fmt.Errorf("%s holds no %s", dir, sharedDocument)
	}
	text, err := yaml.Marshal(joined)
	if err != nil {
		return nil, fmt.Errorf("writing the documents of %s as one: %w", dir, err)
	}
	return text, nil
}

// add adds the paths and the components of other to d's.
func (d document) add(other document) error {
	if err := addMembers(d.Paths, other.Paths); err != nil {
		return err
	}
	for kind, members := range other.Components {
		if d.Components[kind] == nil {
			d.Components[kind] = map[string]any{}
		}
		if err := addMembers(d.Components[kind], members); err != nil {
			return err
		}
	}
	return nil
}

// addMembers adds members to all, which holds none of their names yet, with their references into sharedDocument made
// references within the one document.
func addMembers(all, members map[string]any) error {
	for name, member := range members {
		if _, taken := all[name]; taken {
			return fmt.Errorf("%s is in another document too", name)
		}
		all[name] = localized(member)
	}
	return nil
}

// localized is value with its references into sharedDocument made references within the document that holds it.
func localized(value any) any {
	switch value := value.(type) {
	case map[string]any:
		for key, member := range value {
			value[key] = localized(member)
		}
	case []any:
		for i, item := range value {
			value[i] = localized(item)
		}
	case string:
		if reference, ok := strings.CutPrefix(value, sharedDocument+"#"); ok {
			return "#" + reference
		}
	}
	return value
}

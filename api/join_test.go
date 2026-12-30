package api

import (
	"strings"
	"testing"
	"testing/fstest"

	"github.com/getkin/kin-openapi/openapi3"
)

// common is a shared document with one schema.
const common = `
openapi: 3.1.0
info: {title: API, version: v1}
servers: [{url: /v1}]
paths: {}
components:
  schemas:
    Person: {type: object, description: Somebody.}
`

// labels is a domain's document, whose label refers to the shared document's person and to its own colour.
const labels = `
openapi: 3.1.0
info: {title: "API, labels", version: v1}
paths:
  /labels:
    get:
      operationId: listLabels
      responses: {"200": {description: The labels.}}
components:
  schemas:
    Color: {type: string}
    Label:
      type: object
      properties:
        color: {$ref: "#/components/schemas/Color"}
        creator: {$ref: "common.yaml#/components/schemas/Person", description: Who made it.}
`

func TestJoin(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name      string
		documents map[string]string
		wantErr   string
	}{
		{name: "a domain beside what is shared", documents: map[string]string{"common.yaml": common, "labels.yaml": labels}},
		{name: "no shared document", documents: map[string]string{"labels.yaml": labels}, wantErr: "no common.yaml"},
		{name: "a path in two documents", documents: map[string]string{"common.yaml": common, "issues.yaml": "paths: {/labels: {}}", "labels.yaml": labels},
			wantErr: "/labels is in another document too"},
		{name: "a schema in two documents", documents: map[string]string{"common.yaml": common, "issues.yaml": "components: {schemas: {Label: {}}}", "labels.yaml": labels},
			wantErr: "Label is in another document too"},
		{name: "a document that isn't YAML", documents: map[string]string{"common.yaml": common, "labels.yaml": "{"}, wantErr: "parsing rest/labels.yaml"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()
			files := fstest.MapFS{}
			for name, text := range test.documents {
				files["rest/"+name] = &fstest.MapFile{Data: []byte(text)}
			}
			document, err := join(files, "rest")
			if test.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), test.wantErr) {
					t.Fatalf("joining answered error %v, want one that says %q", err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("joining: %v", err)
			}
			checkJoined(t, document)
		})
	}
}

// checkJoined checks that document is common and labels as one contract.
func checkJoined(t *testing.T, document []byte) {
	t.Helper()
	contract, err := load("rest", document)
	if err != nil {
		t.Fatalf("reading the joined document: %v", err)
	}
	if contract.Info.Title != "API" || len(contract.Servers) != 1 {
		t.Errorf("the contract is %q with %d servers, want the shared document's title and its server", contract.Info.Title, len(contract.Servers))
	}
	if contract.Paths.Value("/labels") == nil {
		t.Error("the contract lacks path /labels")
	}
	creator := contract.Components.Schemas["Label"].Value.Properties["creator"]
	if creator.Ref != "#/components/schemas/Person" || creator.Value == nil || !creator.Value.Type.Is(openapi3.TypeObject) {
		t.Errorf("the label's creator is reference %q, want one to the contract's own Person", creator.Ref)
	}
	if !strings.Contains(string(document), "Who made it.") {
		t.Error("what stands beside a reference to the shared document is gone")
	}
}

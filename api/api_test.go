package api_test

import (
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"

	"cobranch.dev/api"
	"cobranch.dev/internal/adapters/adminapi"
	"cobranch.dev/internal/adapters/rest/accountapi"
	"cobranch.dev/internal/adapters/rest/agentsapi"
	"cobranch.dev/internal/adapters/rest/artifactsapi"
	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/adapters/rest/codeapi"
	"cobranch.dev/internal/adapters/rest/deliveryapi"
	"cobranch.dev/internal/adapters/rest/installationapi"
	"cobranch.dev/internal/adapters/rest/issuesapi"
	"cobranch.dev/internal/adapters/rest/jobsapi"
	"cobranch.dev/internal/adapters/rest/mirrorsapi"
	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/adapters/rest/publicationapi"
	"cobranch.dev/internal/adapters/rest/reposapi"
	"cobranch.dev/internal/adapters/rest/reviewsapi"
	"cobranch.dev/internal/adapters/rest/secretsapi"
	"cobranch.dev/internal/adapters/rest/webhooksapi"
)

// TestContracts checks that each contract the binary embeds reads, and is the one its server was generated from: every
// operation it holds has a handler in the server, or in one of its domains' servers, and every handler an operation.
func TestContracts(t *testing.T) {
	tests := []struct {
		name     string
		contract func() (*openapi3.T, error)
		servers  []reflect.Type
	}{
		{name: "REST", contract: api.REST, servers: []reflect.Type{
			reflect.TypeFor[accountapi.StrictServerInterface](),
			reflect.TypeFor[agentsapi.StrictServerInterface](),
			reflect.TypeFor[artifactsapi.StrictServerInterface](),
			reflect.TypeFor[chatsapi.StrictServerInterface](),
			reflect.TypeFor[codeapi.StrictServerInterface](),
			reflect.TypeFor[deliveryapi.StrictServerInterface](),
			reflect.TypeFor[installationapi.StrictServerInterface](),
			reflect.TypeFor[issuesapi.StrictServerInterface](),
			reflect.TypeFor[jobsapi.StrictServerInterface](),
			reflect.TypeFor[mirrorsapi.StrictServerInterface](),
			reflect.TypeFor[orgsapi.StrictServerInterface](),
			reflect.TypeFor[publicationapi.StrictServerInterface](),
			reflect.TypeFor[reposapi.StrictServerInterface](),
			reflect.TypeFor[reviewsapi.StrictServerInterface](),
			reflect.TypeFor[secretsapi.StrictServerInterface](),
			reflect.TypeFor[webhooksapi.StrictServerInterface](),
		}},
		{name: "Admin", contract: api.Admin, servers: []reflect.Type{reflect.TypeFor[adminapi.StrictServerInterface]()}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()
			spec, err := test.contract()
			if err != nil {
				t.Fatalf("reading the contract: %v", err)
			}
			operations, handlers := handlerNames(spec), methodNames(test.servers)
			for _, name := range missing(operations, handlers) {
				t.Errorf("operation %s has no handler", name)
			}
			for _, name := range missing(handlers, operations) {
				t.Errorf("handler %s has no operation", name)
			}
		})
	}
}

// handlerNames are the names the server gives the handlers of spec's operations: each operation's ID, with a capital.
func handlerNames(spec *openapi3.T) []string {
	var names []string
	for _, item := range spec.Paths.Map() {
		for _, operation := range item.Operations() {
			names = append(names, strings.ToUpper(operation.OperationID[:1])+operation.OperationID[1:])
		}
	}
	return names
}

// methodNames are the names of servers' methods.
func methodNames(servers []reflect.Type) []string {
	var names []string
	for _, server := range servers {
		for i := range server.NumMethod() {
			names = append(names, server.Method(i).Name)
		}
	}
	return names
}

// missing are the names in names that others lacks.
func missing(names, others []string) []string {
	return slices.DeleteFunc(slices.Clone(names), func(name string) bool { return slices.Contains(others, name) })
}

package restclient

import (
	"context"
	"net/http"

	"cobranch.dev/internal/adapters/restclient/agentsclient"
	"cobranch.dev/internal/adapters/restclient/artifactsclient"
	"cobranch.dev/internal/adapters/restclient/chatsclient"
	"cobranch.dev/internal/adapters/restclient/codeclient"
	"cobranch.dev/internal/adapters/restclient/issuesclient"
	"cobranch.dev/internal/adapters/restclient/orgsclient"
	"cobranch.dev/internal/adapters/restclient/reposclient"
	"cobranch.dev/internal/adapters/restclient/reviewsclient"
)

// doer sends a request and answers its response, as an http.Client does.
type doer interface {
	Do(req *http.Request) (*http.Response, error)
}

// clients are the generated clients of the REST API's domains, one for each.
type clients struct {
	agents    agentsclient.ClientWithResponses
	artifacts artifactsclient.ClientWithResponses
	chats     chatsclient.ClientWithResponses
	code      codeclient.ClientWithResponses
	issues    issuesclient.ClientWithResponses
	orgs      orgsclient.ClientWithResponses
	repos     reposclient.ClientWithResponses
	reviews   reviewsclient.ClientWithResponses
}

// newClients returns the clients of the REST API whose paths start at server, which ends with a slash. They send their
// requests through requests, each once authorize has signed it.
func newClients(server string, requests doer, authorize func(context.Context, *http.Request) error) clients {
	return clients{
		agents: agentsclient.ClientWithResponses{ClientInterface: &agentsclient.Client{
			Server: server, Client: requests, RequestEditors: []agentsclient.RequestEditorFn{authorize},
		}},
		artifacts: artifactsclient.ClientWithResponses{ClientInterface: &artifactsclient.Client{
			Server: server, Client: requests, RequestEditors: []artifactsclient.RequestEditorFn{authorize},
		}},
		chats: chatsclient.ClientWithResponses{ClientInterface: &chatsclient.Client{
			Server: server, Client: requests, RequestEditors: []chatsclient.RequestEditorFn{authorize},
		}},
		code: codeclient.ClientWithResponses{ClientInterface: &codeclient.Client{
			Server: server, Client: requests, RequestEditors: []codeclient.RequestEditorFn{authorize},
		}},
		issues: issuesclient.ClientWithResponses{ClientInterface: &issuesclient.Client{
			Server: server, Client: requests, RequestEditors: []issuesclient.RequestEditorFn{authorize},
		}},
		orgs: orgsclient.ClientWithResponses{ClientInterface: &orgsclient.Client{
			Server: server, Client: requests, RequestEditors: []orgsclient.RequestEditorFn{authorize},
		}},
		repos: reposclient.ClientWithResponses{ClientInterface: &reposclient.Client{
			Server: server, Client: requests, RequestEditors: []reposclient.RequestEditorFn{authorize},
		}},
		reviews: reviewsclient.ClientWithResponses{ClientInterface: &reviewsclient.Client{
			Server: server, Client: requests, RequestEditors: []reviewsclient.RequestEditorFn{authorize},
		}},
	}
}

package restclient

//go:generate -command oapi-codegen go tool oapi-codegen -config oapi-codegen.yaml
//go:generate oapi-codegen -package agentsclient -o agentsclient/agentsclient.gen.go ../../../api/rest/agents.yaml
//go:generate oapi-codegen -package artifactsclient -o artifactsclient/artifactsclient.gen.go ../../../api/rest/artifacts.yaml
//go:generate oapi-codegen -package chatsclient -o chatsclient/chatsclient.gen.go ../../../api/rest/chats.yaml
//go:generate oapi-codegen -package codeclient -o codeclient/codeclient.gen.go ../../../api/rest/code.yaml
//go:generate oapi-codegen -package issuesclient -o issuesclient/issuesclient.gen.go ../../../api/rest/issues.yaml
//go:generate oapi-codegen -package orgsclient -o orgsclient/orgsclient.gen.go ../../../api/rest/orgs.yaml
//go:generate oapi-codegen -package reposclient -o reposclient/reposclient.gen.go ../../../api/rest/repos.yaml
//go:generate oapi-codegen -package reviewsclient -o reviewsclient/reviewsclient.gen.go ../../../api/rest/reviews.yaml

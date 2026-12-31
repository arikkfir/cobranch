package rest

import (
	"net/http"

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

// middleware wraps the handler of an operation.
type middleware = func(http.Handler) http.Handler

// routes adds the operations of every domain to mux, under BaseURL, each behind inner and then outer. Every domain's
// document of api/rest/ has a server of its own, and a implements them all.
func (a api) routes(mux *http.ServeMux, inner, outer middleware) {
	accountapi.HandlerWithOptions(
		accountapi.NewStrictHandlerWithOptions(a, nil, accountapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		accountapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []accountapi.MiddlewareFunc{inner, outer}})
	agentsapi.HandlerWithOptions(
		agentsapi.NewStrictHandlerWithOptions(a, nil, agentsapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		agentsapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []agentsapi.MiddlewareFunc{inner, outer}})
	artifactsapi.HandlerWithOptions(
		artifactsapi.NewStrictHandlerWithOptions(a, nil, artifactsapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		artifactsapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []artifactsapi.MiddlewareFunc{inner, outer}})
	chatsapi.HandlerWithOptions(
		chatsapi.NewStrictHandlerWithOptions(a, []chatsapi.StrictMiddlewareFunc{announceEnd}, chatsapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		chatsapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []chatsapi.MiddlewareFunc{inner, outer}})
	codeapi.HandlerWithOptions(
		codeapi.NewStrictHandlerWithOptions(a, nil, codeapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		codeapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []codeapi.MiddlewareFunc{inner, outer}})
	deliveryapi.HandlerWithOptions(
		deliveryapi.NewStrictHandlerWithOptions(a, nil, deliveryapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		deliveryapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []deliveryapi.MiddlewareFunc{inner, outer}})
	installationapi.HandlerWithOptions(
		installationapi.NewStrictHandlerWithOptions(a, nil, installationapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		installationapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []installationapi.MiddlewareFunc{inner, outer}})
	issuesapi.HandlerWithOptions(
		issuesapi.NewStrictHandlerWithOptions(a, nil, issuesapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		issuesapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []issuesapi.MiddlewareFunc{inner, outer}})
	jobsapi.HandlerWithOptions(
		jobsapi.NewStrictHandlerWithOptions(a, nil, jobsapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		jobsapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []jobsapi.MiddlewareFunc{inner, outer}})
	mirrorsapi.HandlerWithOptions(
		mirrorsapi.NewStrictHandlerWithOptions(a, nil, mirrorsapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		mirrorsapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []mirrorsapi.MiddlewareFunc{inner, outer}})
	orgsapi.HandlerWithOptions(
		orgsapi.NewStrictHandlerWithOptions(a, nil, orgsapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		orgsapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []orgsapi.MiddlewareFunc{inner, outer}})
	publicationapi.HandlerWithOptions(
		publicationapi.NewStrictHandlerWithOptions(a, nil, publicationapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		publicationapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []publicationapi.MiddlewareFunc{inner, outer}})
	reposapi.HandlerWithOptions(
		reposapi.NewStrictHandlerWithOptions(a, nil, reposapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		reposapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []reposapi.MiddlewareFunc{inner, outer}})
	reviewsapi.HandlerWithOptions(
		reviewsapi.NewStrictHandlerWithOptions(a, nil, reviewsapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		reviewsapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []reviewsapi.MiddlewareFunc{inner, outer}})
	secretsapi.HandlerWithOptions(
		secretsapi.NewStrictHandlerWithOptions(a, nil, secretsapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		secretsapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []secretsapi.MiddlewareFunc{inner, outer}})
	webhooksapi.HandlerWithOptions(
		webhooksapi.NewStrictHandlerWithOptions(a, nil, webhooksapi.StrictHTTPServerOptions{RequestErrorHandlerFunc: badRequest, ResponseErrorHandlerFunc: internalError}),
		webhooksapi.StdHTTPServerOptions{BaseURL: BaseURL, BaseRouter: mux, ErrorHandlerFunc: badRequest, Middlewares: []webhooksapi.MiddlewareFunc{inner, outer}})
}

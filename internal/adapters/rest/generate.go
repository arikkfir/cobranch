package rest

//go:generate -command oapi-codegen go tool oapi-codegen -config oapi-codegen.yaml
//go:generate oapi-codegen -package accountapi -o accountapi/accountapi.gen.go ../../../api/rest/account.yaml
//go:generate oapi-codegen -package agentsapi -o agentsapi/agentsapi.gen.go ../../../api/rest/agents.yaml
//go:generate oapi-codegen -package artifactsapi -o artifactsapi/artifactsapi.gen.go ../../../api/rest/artifacts.yaml
//go:generate oapi-codegen -package chatsapi -o chatsapi/chatsapi.gen.go ../../../api/rest/chats.yaml
//go:generate oapi-codegen -package codeapi -o codeapi/codeapi.gen.go ../../../api/rest/code.yaml
//go:generate oapi-codegen -package commonapi -o commonapi/commonapi.gen.go ../../../api/rest/common.yaml
//go:generate oapi-codegen -package deliveryapi -o deliveryapi/deliveryapi.gen.go ../../../api/rest/delivery.yaml
//go:generate oapi-codegen -package installationapi -o installationapi/installationapi.gen.go ../../../api/rest/installation.yaml
//go:generate oapi-codegen -package issuesapi -o issuesapi/issuesapi.gen.go ../../../api/rest/issues.yaml
//go:generate oapi-codegen -package jobsapi -o jobsapi/jobsapi.gen.go ../../../api/rest/jobs.yaml
//go:generate oapi-codegen -package mirrorsapi -o mirrorsapi/mirrorsapi.gen.go ../../../api/rest/mirrors.yaml
//go:generate oapi-codegen -package orgsapi -o orgsapi/orgsapi.gen.go ../../../api/rest/orgs.yaml
//go:generate oapi-codegen -package publicationapi -o publicationapi/publicationapi.gen.go ../../../api/rest/publication.yaml
//go:generate oapi-codegen -package reposapi -o reposapi/reposapi.gen.go ../../../api/rest/repos.yaml
//go:generate oapi-codegen -package reviewsapi -o reviewsapi/reviewsapi.gen.go ../../../api/rest/reviews.yaml
//go:generate oapi-codegen -package secretsapi -o secretsapi/secretsapi.gen.go ../../../api/rest/secrets.yaml
//go:generate oapi-codegen -package webhooksapi -o webhooksapi/webhooksapi.gen.go ../../../api/rest/webhooks.yaml

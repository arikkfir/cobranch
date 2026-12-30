package graphql

import (
	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/limits"
	"cobranch.dev/internal/services/repos"
)

// quota is q as the API shows it.
func quota(q limits.Quota) *models.Usage {
	return &models.Usage{Amount: q.Used, Limit: q.Limit}
}

// organizationUsage is u as the API shows it.
func organizationUsage(u repos.Usage) *models.OrganizationUsage {
	return &models.OrganizationUsage{Repositories: quota(u.Repositories), GitData: quota(u.GitData), Artifacts: quota(u.Artifacts), RunArtifacts: quota(u.RunArtifacts),
		ByRepository: mapAll(u.ByRepository, func(r repos.RepositoryUsage) *models.RepositoryUsage {
			return &models.RepositoryUsage{Repository: repository(r.Repository), GitDataBytes: r.GitData}
		})}
}

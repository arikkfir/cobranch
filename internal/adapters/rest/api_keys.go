package rest

import (
	"context"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/services/orgs"
)

// apiKey is k as the API shows it.
func apiKey(k orgs.APIKey) orgsapi.APIKey {
	out := orgsapi.APIKey{Id: k.ID, OrgID: k.OrgID, Name: k.Name, CreatedAt: k.CreatedAt, Roles: nonNil(mapAll(k.Roles, role)), Secrets: nonNil(mapAll(k.Secrets, apiKeySecret))}
	if k.CreatedBy != uuid.Nil {
		out.CreatedByID = &k.CreatedBy
	}
	return out
}

func apiKeySecret(s orgs.Secret) orgsapi.APIKeySecret {
	return orgsapi.APIKeySecret{Id: s.ID, Hint: s.Hint, CreatedAt: s.CreatedAt, ExpiresAt: timeOrNil(s.ExpiresAt), LastUsedAt: timeOrNil(s.LastUsedAt), RevokedAt: timeOrNil(s.RevokedAt)}
}

// timeOrNil is t, or nil for the zero time, which the API leaves out.
func timeOrNil(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}

// expiry is what the body says about a secret's end.
func expiry(expiresAt *time.Time, neverExpires *bool) orgs.Expiry {
	var e orgs.Expiry
	if expiresAt != nil {
		e.At = *expiresAt
	}
	if neverExpires != nil {
		e.Never = *neverExpires
	}
	return e
}

// ListAPIKeys lists the organization's API keys; with If-None-Match and wait, it waits up to wait seconds for the list
// to change before it answers 304.
func (a api) ListAPIKeys(ctx context.Context, req orgsapi.ListAPIKeysRequestObject) (orgsapi.ListAPIKeysResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]orgs.APIKey, error) {
		list, err := a.orgs.APIKeys(ctx, v, org.ID)
		return list, fail(err, "organization")
	}, func(ctx context.Context) (<-chan []orgs.APIKey, error) {
		lists, err := a.orgs.FollowAPIKeys(ctx, v, org.ID)
		return lists, fail(err, "organization")
	}, func(list []orgs.APIKey) (orgsapi.ListAPIKeysResponseObject, bool, error) {
		out := orgsapi.ListAPIKeys200JSONResponse{}
		out.Body.ApiKeys = nonNil(mapAll(list, apiKey))
		return listAnswer("api_keys", out.Body, req.Params.IfNoneMatch,
			func(etag string) orgsapi.ListAPIKeysResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) orgsapi.ListAPIKeysResponseObject {
				return orgsapi.ListAPIKeys304Response{Headers: orgsapi.ListAPIKeys304ResponseHeaders{ETag: etag}}
			})
	})
}

// CreateAPIKey makes an API key and shows its first secret once.
func (a api) CreateAPIKey(ctx context.Context, req orgsapi.CreateAPIKeyRequestObject) (orgsapi.CreateAPIKeyResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	in := orgs.APIKeyInput{Name: req.Body.Name, RoleIDs: req.Body.RoleIDs, Expiry: expiry(req.Body.ExpiresAt, req.Body.NeverExpires)}
	key, secret, err := a.orgs.CreateAPIKey(ctx, v, org.ID, in)
	if err != nil {
		return nil, fail(err, "role")
	}
	return orgsapi.CreateAPIKey201JSONResponse{ApiKey: apiKey(key), Secret: secret}, nil
}

// RotateAPIKey gives the key a new secret and shows it once.
func (a api) RotateAPIKey(ctx context.Context, req orgsapi.RotateAPIKeyRequestObject) (orgsapi.RotateAPIKeyResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	var e orgs.Expiry
	if req.Body != nil {
		e = expiry(req.Body.ExpiresAt, req.Body.NeverExpires)
	}
	key, secret, err := a.orgs.RotateAPIKey(ctx, v, org.ID, req.KeyID, e)
	if err != nil {
		return nil, fail(err, "api_key")
	}
	return orgsapi.RotateAPIKey201JSONResponse{ApiKey: apiKey(key), Secret: secret}, nil
}

// RevokeAPIKeySecret revokes one of the key's secrets.
func (a api) RevokeAPIKeySecret(ctx context.Context, req orgsapi.RevokeAPIKeySecretRequestObject) (orgsapi.RevokeAPIKeySecretResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.orgs.RevokeSecret(ctx, v, org.ID, req.KeyID, req.SecretID); err != nil {
		return nil, fail(err, "secret")
	}
	return orgsapi.RevokeAPIKeySecret204Response{}, nil
}

// DeleteAPIKey deletes an API key with its secrets and grants.
func (a api) DeleteAPIKey(ctx context.Context, req orgsapi.DeleteAPIKeyRequestObject) (orgsapi.DeleteAPIKeyResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.orgs.DeleteAPIKey(ctx, v, org.ID, req.KeyID); err != nil {
		return nil, fail(err, "api_key")
	}
	return orgsapi.DeleteAPIKey204Response{}, nil
}

// GrantAPIKeyRole gives an API key another role at the organization.
func (a api) GrantAPIKeyRole(ctx context.Context, req orgsapi.GrantAPIKeyRoleRequestObject) (orgsapi.GrantAPIKeyRoleResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.orgs.GrantKeyRole(ctx, v, org.ID, req.KeyID, req.Body.RoleID); err != nil {
		return nil, fail(err, "api_key")
	}
	return orgsapi.GrantAPIKeyRole204Response{}, nil
}

// RevokeAPIKeyRole takes a role from an API key at the organization.
func (a api) RevokeAPIKeyRole(ctx context.Context, req orgsapi.RevokeAPIKeyRoleRequestObject) (orgsapi.RevokeAPIKeyRoleResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.orgs.RevokeKeyRole(ctx, v, org.ID, req.KeyID, req.RoleID); err != nil {
		return nil, fail(err, "grant")
	}
	return orgsapi.RevokeAPIKeyRole204Response{}, nil
}

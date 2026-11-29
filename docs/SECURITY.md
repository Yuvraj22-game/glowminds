# Security response: Dialogflow service-account key

Treat any exposed service-account key as compromised even if its file is no
longer in the working tree. Rotating the key is mandatory; rewriting history
alone does not revoke it.

## Rotate and revoke

1. In Google Cloud Console, open **IAM & Admin → Service Accounts** for the
   affected project and identify the Dialogflow service account.
2. Create a replacement key only if a managed identity is unavailable. Store it
   in an approved secrets manager, then update the deployment's
   `GOOGLE_CREDENTIALS_JSON` secret with base64-encoded JSON.
3. Deploy the replacement and verify `GET /ready` returns `200` and a synthetic
   chat succeeds.
4. Disable and delete every old key. Review Cloud Audit Logs for unexpected use
   and remove unused service-account permissions.
5. Never add key JSON or encoded credentials to source control, Docker build
   arguments, CI logs, issue comments, or application logs.

## Git-history audit and rewrite

A local scan of all refs in this checkout found no Google service-account
private-key/API-key pattern matches and no tracked credential archive. `.env`
was deliberately not read. This scan does not prove that GitHub caches, forks,
or refs outside this checkout are clean. The original exposed key's exact
repository-relative path could not be established from the available history;
do not guess a path or rewrite history until it is identified.

Coordinate with collaborators, rotate the key first, and use a fresh mirror
clone. The following command removes files matching the credential filename
patterns ignored by this repository:

```sh
git clone --mirror https://github.com/Yuvraj22-game/glowminds.git glowminds-clean.git
cd glowminds-clean.git
git filter-repo \
  --path-glob '*service-account*.json' \
  --path-glob '*service_account*.json' \
  --path-glob '*serviceAccount*.json' \
  --path-glob '*-key.json' \
  --path-glob '*-credentials.json' \
  --path-glob 'credentials*.json' \
  --path-glob 'glowmindsagent-*.json' \
  --invert-paths
git push --force --mirror origin
```

This name-based command cannot remove a key saved under an unrelated filename.
For each exact path found by the audit, add `--path '<exact-repository-relative-
path>'` to the command (or use exact paths instead of the globs). Verify that
the reported path no longer has history with
`git log --all --full-history -- '<exact-repository-relative-path>'`. The
rewrite and force-push are disruptive and must be coordinated; **they have not
been run by this assistant**. Collaborators must discard old clones and freshly
clone the rewritten repository. Open a GitHub Support sensitive-data removal
request if cached views or PR references still expose the secret.

## Local checks

Check that `.env` is ignored and not tracked:

```sh
git check-ignore -v .env
git ls-files --error-unmatch .env
```

The second command should fail when `.env` is not tracked. Review new files
before staging and never print credential values while auditing.

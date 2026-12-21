# SDK release

The manual GitHub Actions workflow in sdk-release.yml defaults to verification.
Select the matching Node and Python version, currently 0.6.0. Review the wheel
and tarball in the packages artifact before publishing.

Configure the sdk-release environment with required reviewers and restrict it to
the default branch. Configure npm and PyPI trusted publishing for the repository,
workflow filename and environment. Check ownership of @smallpdf-us/sdk and
smallpdf-us and confirm the version is unused before choosing a registry.
Run once per destination from the default branch. No tokens belong in source.
The website continues to offer local packages independently of registry releases.

Run python sdk/build.py to refresh the website downloads. To rebuild only the
PHP ZIP run python sdk/build_php.py. Set PHP_TEST_BIN to the PHP CLI path and
run node --test --test-name-pattern="scoped keys" backend/tests/serverRoutes.test.cjs
to test the PHP client against an isolated local API.

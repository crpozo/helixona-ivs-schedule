#!/usr/bin/env bash
# Deploys everything to AWS. Needs the AWS CLI, Node 22+ and credentials for the Helixona account.
#   ./scripts/deploy.sh
# Sign-in uses the shared Helixona login (one account for every Helixona system). This script
# registers the site there as the app client "helixona-ivs" and makes sure the access group exists.
set -euo pipefail
cd "$(dirname "$0")/.."

STACK="${STACK:-helixona-ivs}"
REGION="${REGION:-us-west-2}"
LOGIN_REGION="${LOGIN_REGION:-us-east-1}"
LOGIN_POOL_NAME="${LOGIN_POOL_NAME:-helixona-prod-users}"
ACCESS_GROUP="${ACCESS_GROUP:-iv-schedule}"
ALLOWED_GROUPS="${ALLOWED_GROUPS:-admin,staff,$ACCESS_GROUP}"
SITE_URLS="${SITE_URLS:-}"   # extra addresses the site is served on, space separated, no trailing slash
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
BUCKET="${BUCKET:-$STACK-deploy-$ACCOUNT-$REGION}"
cog() { aws cognito-idp --region "$LOGIN_REGION" "$@"; }

npm test
./scripts/build.sh

# ---- shared login ---------------------------------------------------------------
POOL_ID="$(cog list-user-pools --max-results 60 --query "UserPools[?Name=='$LOGIN_POOL_NAME'].Id | [0]" --output text)"
[ "$POOL_ID" != "None" ] || { echo "Shared user pool $LOGIN_POOL_NAME not found in $LOGIN_REGION" >&2; exit 1; }
LOGIN_PREFIX="$(cog describe-user-pool --user-pool-id "$POOL_ID" --query UserPool.Domain --output text)"
LOGIN_DOMAIN="$LOGIN_PREFIX.auth.$LOGIN_REGION.amazoncognito.com"
cog get-group --user-pool-id "$POOL_ID" --group-name "$ACCESS_GROUP" >/dev/null 2>&1 ||
  cog create-group --user-pool-id "$POOL_ID" --group-name "$ACCESS_GROUP" \
    --description "May open the IV Schedule (IV prescriptions and daily IV sheet)" >/dev/null
CLIENT_ID="$(cog list-user-pool-clients --user-pool-id "$POOL_ID" --max-results 60 \
  --query "UserPoolClients[?ClientName=='$STACK'].ClientId | [0]" --output text)"
if [ "$CLIENT_ID" = "None" ]; then
  # Callback addresses are filled in below, once the site's address is known.
  CLIENT_ID="$(cog create-user-pool-client --user-pool-id "$POOL_ID" --client-name "$STACK" --no-generate-secret \
    --query UserPoolClient.ClientId --output text)"
fi

# ---- the site ---------------------------------------------------------------------
if ! aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  aws s3 mb "s3://$BUCKET" --region "$REGION"
  aws s3api put-public-access-block --bucket "$BUCKET" \
    --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
fi
aws cloudformation package --region "$REGION" --template-file template.yaml \
  --s3-bucket "$BUCKET" --output-template-file packaged.yaml >/dev/null
aws cloudformation deploy --region "$REGION" --stack-name "$STACK" --template-file packaged.yaml \
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND --no-fail-on-empty-changeset \
  --parameter-overrides "LoginDomain=$LOGIN_DOMAIN" "LoginClientId=$CLIENT_ID" "AllowedGroups=$ALLOWED_GROUPS"

# ---- tell the shared login where the site lives -------------------------------------
FN_URL="$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='WebsiteUrl'].OutputValue | [0]" --output text)"
# (Passed as JSON: some AWS CLI versions try to download any argument that looks like a web address.)
CLIENT_JSON="$(POOL_ID="$POOL_ID" CLIENT_ID="$CLIENT_ID" STACK="$STACK" URLS="${FN_URL%/} $SITE_URLS" node -e '
  const urls = process.env.URLS.split(/\s+/).filter(Boolean);
  console.log(JSON.stringify({
    UserPoolId: process.env.POOL_ID, ClientId: process.env.CLIENT_ID, ClientName: process.env.STACK,
    AllowedOAuthFlowsUserPoolClient: true, AllowedOAuthFlows: ["code"], AllowedOAuthScopes: ["openid", "email"],
    SupportedIdentityProviders: ["COGNITO"],
    CallbackURLs: urls.map((u) => u + "/auth/callback"), LogoutURLs: urls.map((u) => u + "/signed-out"),
  }));')"
cog update-user-pool-client --cli-input-json "$CLIENT_JSON" >/dev/null

# Helixona look for this site's sign-in page (only this site's; other systems are not changed).
cog set-ui-customization --user-pool-id "$POOL_ID" --client-id "$CLIENT_ID" \
  --css "$(cat assets/login.css)" --image-file fileb://assets/login-logo.png >/dev/null

aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output table
echo "Sign-in: shared login $LOGIN_POOL_NAME; access for groups: $ALLOWED_GROUPS"

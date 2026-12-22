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
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
BUCKET="${BUCKET:-$STACK-deploy-$ACCOUNT-$REGION}"
cog() { aws cognito-idp --region "$LOGIN_REGION" "$@"; }

npm test
./scripts/build.sh

# ---- shared login ---------------------------------------------------------------
POOL_ID="$(cog list-user-pools --max-results 60 --query "UserPools[?Name=='$LOGIN_POOL_NAME'].Id | [0]" --output text)"
[ "$POOL_ID" != "None" ] || { echo "Shared user pool $LOGIN_POOL_NAME not found in $LOGIN_REGION" >&2; exit 1; }
cog get-group --user-pool-id "$POOL_ID" --group-name "$ACCESS_GROUP" >/dev/null 2>&1 ||
  cog create-group --user-pool-id "$POOL_ID" --group-name "$ACCESS_GROUP" \
    --description "May open the IV Schedule (IV prescriptions and daily IV sheet)" >/dev/null
CLIENT_ID="$(cog list-user-pool-clients --user-pool-id "$POOL_ID" --max-results 60 \
  --query "UserPoolClients[?ClientName=='$STACK'].ClientId | [0]" --output text)"
# The site signs people in itself (same screen as Helixona Assistant), server to server, so its
# app client has a secret and allows password sign-in. An older client without a secret is replaced.
if [ "$CLIENT_ID" != "None" ] && [ "$(cog describe-user-pool-client --user-pool-id "$POOL_ID" --client-id "$CLIENT_ID" \
      --query 'length(UserPoolClient.ClientSecret || `""`)' --output text)" = "0" ]; then
  cog delete-user-pool-client --user-pool-id "$POOL_ID" --client-id "$CLIENT_ID"
  CLIENT_ID=None
fi
if [ "$CLIENT_ID" = "None" ]; then
  CLIENT_ID="$(cog create-user-pool-client --user-pool-id "$POOL_ID" --client-name "$STACK" --generate-secret \
    --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH \
    --prevent-user-existence-errors ENABLED --query UserPoolClient.ClientId --output text)"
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
  --parameter-overrides "LoginPoolId=$POOL_ID" "LoginClientId=$CLIENT_ID" "LoginRegion=$LOGIN_REGION" "AllowedGroups=$ALLOWED_GROUPS"

aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output table
echo "Sign-in: shared login $LOGIN_POOL_NAME; access for groups: $ALLOWED_GROUPS"

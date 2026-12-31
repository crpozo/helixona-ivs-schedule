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
# The site's own address, for example SITE_DOMAIN=iv.example.com (optional; once given it is kept between deploys).
# It needs two DNS records, which this script prints: one proves the address is yours, so AWS issues its
# certificate, and one points the address at the site. Run the script again once the certificate is issued.
SITE_DOMAIN="${SITE_DOMAIN:-}"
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
DOMAIN=()
if [ -n "$SITE_DOMAIN" ]; then
  acm() { aws acm --region us-east-1 "$@"; }   # CloudFront reads certificates from us-east-1 only
  CERT="$(acm list-certificates --certificate-statuses ISSUED PENDING_VALIDATION --query "CertificateSummaryList[?DomainName=='$SITE_DOMAIN'].CertificateArn | [0]" --output text)"
  [ "$CERT" != "None" ] || CERT="$(acm request-certificate --domain-name "$SITE_DOMAIN" --validation-method DNS --query CertificateArn --output text)"
  ISSUED="$(acm describe-certificate --certificate-arn "$CERT" --query "Certificate.Status=='ISSUED'" --output text)"
  DOMAIN=("SiteDomain=$SITE_DOMAIN" "SiteCertificateArn=$([ "$ISSUED" != "True" ] || echo "$CERT")")
fi
aws cloudformation package --region "$REGION" --template-file template.yaml \
  --s3-bucket "$BUCKET" --output-template-file packaged.yaml >/dev/null
aws cloudformation deploy --region "$REGION" --stack-name "$STACK" --template-file packaged.yaml \
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND --no-fail-on-empty-changeset \
  --parameter-overrides "LoginPoolId=$POOL_ID" "LoginClientId=$CLIENT_ID" "LoginRegion=$LOGIN_REGION" "AllowedGroups=$ALLOWED_GROUPS" ${DOMAIN[@]+"${DOMAIN[@]}"}

aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output table
echo "Sign-in: shared login $LOGIN_POOL_NAME; access for groups: $ALLOWED_GROUPS"
if [ -n "$SITE_DOMAIN" ]; then
  TARGET="$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='SiteAddressTarget'].OutputValue | [0]" --output text)"
  if [ "$ISSUED" = "True" ]; then echo "The site answers at https://$SITE_DOMAIN once its DNS record is in place:"
  else echo "Add these two DNS records for $SITE_DOMAIN, then run this script again:"
    acm describe-certificate --certificate-arn "$CERT" --query 'Certificate.DomainValidationOptions[0].ResourceRecord.[Type,Name,Value]' --output text
  fi
  printf 'CNAME\t%s\t%s\n' "$SITE_DOMAIN" "$TARGET"
fi

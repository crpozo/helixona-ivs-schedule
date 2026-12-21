#!/usr/bin/env bash
# Deploys everything to AWS. Needs the AWS CLI v2 and credentials for the target account.
#   STACK=helixona-ivs REGION=us-west-2 ./scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

STACK="${STACK:-helixona-ivs}"
REGION="${REGION:-us-west-2}"
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
BUCKET="${BUCKET:-$STACK-deploy-$ACCOUNT-$REGION}"

npm test
./scripts/build.sh

if ! aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  aws s3 mb "s3://$BUCKET" --region "$REGION"
  aws s3api put-public-access-block --bucket "$BUCKET" \
    --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
fi

aws cloudformation package --region "$REGION" --template-file template.yaml \
  --s3-bucket "$BUCKET" --output-template-file packaged.yaml >/dev/null
aws cloudformation deploy --region "$REGION" --stack-name "$STACK" --template-file packaged.yaml \
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND --no-fail-on-empty-changeset

aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output table

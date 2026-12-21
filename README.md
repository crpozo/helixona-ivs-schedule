# Helixona IV Schedule

A small website for tracking IV prescriptions and printing each day's IV appointments.

- **Prescriptions** – per patient: IV prescribed, date prescribed, expiration date, how many were
  prescribed, how many have been given, who prescribed it, remarks. Expired and soon-to-expire
  prescriptions are highlighted.
- **Daily schedule** – the day's appointments in three columns (IV 1, IV 2, IV 3) with a **Print**
  button. Each appointment shows which IV number the patient is on ("IV 4 of 10") and a warning when
  the prescription is expired, used up, or missing.
- **Morning sync** – a job that runs every day at 6:00 AM California time to pull the data from
  eClinicalWorks (eCW).

## Status

| Part | State |
| --- | --- |
| Website, daily print sheet, manual entry | Working; tested locally |
| AWS template (database, staff sign-in, 6 AM schedule) | Written and linted; **not yet deployed** |
| eCW sync: headless browser, flow, merge | Built and tested (browser bundle starts; not yet run in AWS) |
| eCW sync: the eCW screen steps | **Not built** – see below |

### What the eCW connection still needs

The sync signs in to eCW with an automated (headless) browser. The browser, the sign-in/read flow
and the merge into the database are built and tested; the eCW-specific steps in
`src/sync/ecw-screens.mjs` (which fields to type into, where to click, which cells to read) are not,
because they have to be written against the real screens. Until then the 6 AM job runs, records
"Reading the eCW screens has not been built yet", and the website shows that banner; records can be
entered by hand in the meantime. To finish it we need:

1. The practice's eCW web address and a dedicated login for this job. The login must not require a
   texted or app code at sign-in, or the job cannot log in unattended.
2. An outline of each screen, captured with the helper below.

#### Capturing the eCW screens safely

On a computer that can open eCW (Node 22+ installed):

```bash
npm install --no-save playwright
```

```bash
npx playwright install chromium
```

```bash
node scripts/ecw-capture.mjs https://<your eCW address>
```

A browser opens. Log in by hand, go to a screen, then type a name for it in the terminal and press
Enter. Capture: the login page, the page after login, Patient Encounters (last page, showing IV
prescriptions), one opened IV prescription, and the schedule with the IV 1 / IV 2 / IV 3 columns.
Each capture is saved under `.data/ecw-capture/` with every letter and digit masked (names become
`Xxxx Xxx`, dates `9/99/9999`); only column headings and field labels keep their wording. The
password is never recorded. Look the files over before sharing them.

## Run locally

```bash
npm run dev -- --seed
```

Opens on http://localhost:3000 with made-up sample records and no sign-in. Data is kept in
`.data/db.json`. Run the tests with `npm test`. There are no dependencies to install (Node 22+).

## Deploy to AWS

Requires the AWS CLI, Node 22+ and credentials for the target account.

```bash
STACK=helixona-ivs REGION=us-west-2 ./scripts/deploy.sh
```

This creates a DynamoDB table (encrypted, point-in-time recovery), two Lambda functions (website and
sync), a Cognito user pool for staff sign-in, two Secrets Manager secrets, and an EventBridge
schedule (`cron(0 6 * * ? *)`, time zone `America/Los_Angeles`). The script prints the website URL.

After deploying:

1. Create a login for each staff member (they receive a temporary password by email; there is no
   self sign-up):

   ```bash
   aws cognito-idp admin-create-user --user-pool-id <UserPoolId> --username <staff email>
   ```

2. When the eCW screen steps exist, save the eCW address and login in the secret shown as
   `EcwSecretArn` (JSON keys `url`, `username`, `password`). Never put them in this repository.

3. To run the sync on demand:

   ```bash
   aws lambda invoke --function-name <SyncFunctionName> /dev/stdout
   ```

## Patient data

This site holds protected health information. Before real patient data goes in, the AWS account
needs a signed Business Associate Addendum with AWS (AWS Artifact). The app requires sign-in for
every page, keeps an audit log of who changed which record (record ids only), and never writes
patient details to logs. Do not commit real patient names to this repository; the sample data is
fictional.

## Layout

```
src/shared/   business rules (status, matching, validation) and storage
src/web/      website: routing, pages, sign-in
src/sync/     6 AM job: headless browser, eCW screen steps (not mapped yet), merge into the database
scripts/      local dev server, build, deploy, eCW screen capture
template.yaml AWS resources
```

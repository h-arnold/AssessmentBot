# Assessment Bot Configuration Options

- [Assessment Bot Configuration Options](#assessment-bot-configuration-options)
  - [Where to Find the Settings](#where-to-find-the-settings)
  - [The Options](#the-options)
    - [Backend Section](#backend-section)
      - [API Key](#api-key)
      - [URL](#url)
    - [Authentication (admin only)](#authentication-admin-only)
    - [Advanced Options Section](#advanced-options-section)
      - [Backend Assessor Batch Size](#backend-assessor-batch-size)
      - [Slides Fetch Batch Size](#slides-fetch-batch-size)
      - [Days Until Auth Revoke](#days-until-auth-revoke)
    - [Database Section](#database-section)
      - [JSON DB Master Index Key](#json-db-master-index-key)
      - [JSON DB Lock Timeout (ms)](#json-db-lock-timeout-ms)
      - [JSON DB Log Level](#json-db-log-level)
      - [JSON DB Backup On Initialise](#json-db-backup-on-initialise)
      - [JSON DB Root Folder ID](#json-db-root-folder-id)

## Where to Find the Settings

1. Open the Assessment Bot web app in your browser.
2. Click **Settings** in the navigation sidebar.
3. Use the **Backend settings** tab for the API key and URL, or the **Authentication** tab for access control (admins only).

## The Options

### Backend Section

**Important:** The **API Key** and **URL** settings are _required_ for Assessment Bot to function. Access control is set in [Authentication (admin only)](#authentication-admin-only).

#### API Key

This authenticates you with the Assessment Bot LLM Service, which you should have set up already. It is the same API key you set in the `API_KEYS` environment variable when deploying the LLM Service.

#### URL

This is the URL of your deployed Assessment Bot LLM Service. It should look something like:
`https://assessment-bot-backend.yourdomain.com/v1/assessor`

---

### Authentication (admin only)

The **Authentication** tab controls who can access Assessment Bot. It is hidden for non-admins, so ask an administrator if you cannot see it.

Open **Settings → Authentication** to configure access. The tab offers two authentication modes:

- **Google Groups:** access is verified against membership of a Google Group. The group email is required (non-blank) in this mode.
- **Script Properties:** access is verified against the app-managed user list, which stores each user's email and role. The user list is required in this mode; the group email does not apply.

On a fresh install, the first person to open the app becomes the sole administrator; everyone else is locked out until that admin configures access.

---

### Advanced Options Section

These values are optional, but can be tuned for throughput and reliability.

#### Backend Assessor Batch Size

**Default:** 120

This is the number of student-response requests Assessment Bot sends to the LLM Service in each batch.

#### Slides Fetch Batch Size

**Default:** 30

This is the number of image fetch requests processed in each batch when working with Slides-based tasks.

#### Days Until Auth Revoke

**Default:** 60 days

After an assessment record has been created, this value controls when the automatic auth-revocation trigger runs.

---

### Database Section

These settings control internal JsonDbApp storage behaviour.

#### JSON DB Master Index Key

**Default:** `ASSESSMENT_BOT_DB_MASTER_INDEX`

The script property key used by JsonDbApp to locate the database index.

#### JSON DB Lock Timeout (ms)

**Default:** 30000

Timeout used when acquiring database locks.

This is also the deadline for a contested save: two operations trying to write at the same time can wait this long before one gives up. Keep it well below the Apps Script execution limit.

#### JSON DB Log Level

**Default:** `INFO`

Controls JsonDbApp logging verbosity.

#### JSON DB Backup On Initialise

**Default:** `false`

When enabled, JsonDbApp creates a backup when initialising the database.

#### JSON DB Root Folder ID

**Default:** empty (unset)

Optional Google Drive folder ID used as the root location for database files.

# Barrow Buddy backend

The migration creates the Supabase tables, policies, and borrowing functions. The database rejects new accounts and email changes outside the exact `cit.edu` domain. Access to application data requires a confirmed CIT email. The MVP uses mailbox access as its eligibility check.

## Hosted Auth settings

In Supabase Authentication settings, enable the Email provider and **Confirm Email**. Keep **Secure Email Change** enabled. Configure the app's Site URL and allowed redirect URLs when the frontend is ready. Configure an SMTP sender that can deliver confirmation emails to CIT inboxes before onboarding students.

## API flow

1. After email confirmation, insert a row into `profiles` with `full_name`, `student_id_number`, and `program`. Supabase assigns the user's UUID, `student` role, and timestamps. Existing profiles can supply their missing student ID and program together on their next edit.
2. To list an item, insert into `items` with `name` and optionally `description`. To browse, select items with `is_available = true`.
3. Call `request_item_with_details` with `p_item_id`, `p_start_at`, `p_end_at`, `p_meetup_spot`, and optional `p_note`. A repeated request while it is pending returns the existing request. Dates must be within the next 90 days; the meetup spot is 1–120 characters and the note is at most 1,000 characters.
4. The item owner calls `accept_borrow_request` with `p_request_id` and `p_due_at`. The deadline may be omitted when the borrower proposed an end date. Otherwise, the owner must provide a deadline within the next 90 days. Decline and return use `update_borrow_request` with `p_action` set to `decline` or `return`; borrowers can set `p_action` to `cancel` while their request is pending.

The two new request RPCs return the updated `borrow_requests` row. The request table stores `requested_start_at`, `requested_end_at`, `meetup_spot`, and `borrower_note`; `due_at` stores the owner-confirmed return deadline. Existing requests remain valid with these fields null.

Conversations are separate from borrow requests. `listing_threads` and `listing_messages` hold the private chat, while `borrow_requests` holds scheduling and request status. Start or open a conversation independently with `send_listing_message`; conversation access remains limited to the borrower and item owner.

Acceptance makes the item unavailable and declines its other pending requests in the same transaction. Recording the return makes the item available again. Only the borrower and item owner can read the request.

After the owner marks a request returned, they can call `submit_borrower_review` once with 1–5 stars and an optional private comment. Any verified student can call `get_borrower_rating` to see only the average stars and review count. Only the borrower can read their own rows in `borrower_reviews`, including comments. Owners can call `get_my_reviewed_request_ids` to hide the review action after submitting, without gaining access to private comments.

Students can read only their own profile. To show the owner's name on a listing, call `get_profile_name` with `p_profile_id` set to the item's `owner_id`. Use Supabase Auth to read the signed-in user's institutional email and to set or change their password. Auth stores the password hash separately.

For an optional profile picture, upload a JPEG, PNG, or WebP (up to 5 MiB) to the private `profile-pictures` bucket at `<user-id>/avatar`. Set the file's content type explicitly and use upsert to replace it. After upload, set `profiles.avatar_path` to that same path. To remove it, delete the Storage object and clear `avatar_path`. Verified CIT users can download pictures with an authenticated Storage request. Only the account owner can upload, replace, or remove their picture.

## Reports and system administrators

`reports` stores student reports about a listing (`item_id`) or a student (`reported_user_id`) with a `reason` and optional `details`. Students can insert reports and read only their own; the reporter's identity is not shown to the reported student. Each reporter can have one open report per subject.

A system administrator is a confirmed `cit.edu` account whose `profiles.role` is `admin`. Students cannot change their own role. To create the first administrator, sign up through the app with a dedicated CIT email, confirm the email, and complete the profile (the display name can be `SystemAdmin`). The account owner sets the password in the sign-up form. After the admin migrations are applied, replace the email below and run this in the Supabase SQL editor:

```sql
do $$
declare admin_user_id uuid;
begin
  select u.id into admin_user_id
  from auth.users u join public.profiles p on p.id = u.id
  where lower(u.email) = lower('admin-account@cit.edu')
    and u.email_confirmed_at is not null
    and borrowbuddy_private.is_cit_email(u.email)
    and p.suspended_at is null;
  if admin_user_id is null then
    raise exception 'Create and verify the CIT account before making it an administrator.';
  end if;
  update public.profiles set role = 'admin' where id = admin_user_id;
end $$;
```

After that, the account opens the Admin console at `/admin` when it signs in. Administrators can promote others from Accounts. `review_report(p_report_id, p_status, p_note, p_remove_listing)` sets the status to `open`, `resolved`, or `dismissed`, stores a private note, and can remove the reported listing (declining its pending requests) unless the item is currently on loan.

## Admin console and suspensions

`20261204170000_add_admin_console.sql` turns the administrator into an IT-style account. Administrators get a separate console instead of the student pages, so they don't borrow or lend.

- `my_account()` returns the signed-in account's `role`, `suspended_at`, and `suspended_reason`. It still works while the account is suspended, so the app can explain the suspension.
- `admin_set_suspended(p_profile_id, p_suspend, p_reason)` suspends or restores a student. A suspended account fails `is_verified_student()`, so it loses access to all app data. Its listings are hidden, its pending requests are cancelled, and pending requests for its items are declined. Administrators cannot suspend themselves or another administrator.
- `admin_set_role(p_profile_id, p_role)` makes an account `admin` or `student`. Administrators cannot change their own role.
- `admin_remove_listing(p_item_id, p_reason)` archives any listing that is not on loan.
- `admin_list_accounts`, `admin_list_listings`, `admin_overview`, `admin_overdue_loans`, and `admin_audit_entries` power the console pages.
- `admin_audit_log` records every admin action, including report reviews. Only administrators can read it.

`20261204210000_add_admin_warnings.sql` adds a formal warning action. Administrators can warn a student from Accounts, or warn or suspend the student named in an open report (the listing owner for listing reports). Acting on a report resolves it in the same transaction. A warning records a required reason, appears in the student's app until acknowledged, and is included in the administrator's activity log. A suspension is reversible and its reason appears when the student signs in. The warning and report action RPCs check the administrator role on the server; clients cannot insert or edit warnings directly.

`20261206120000_protect_moderation_notes_and_active_loans.sql` makes report notes available through the administrator-only `admin_list_reports(p_status)` RPC. Student queries against their reports must name the fields they need and omit `admin_note`. The reporter can see the report status. The reported student receives a warning or sees the deactivation reason through the existing account flow.

A lender with an accepted loan must record the item's return before an administrator can deactivate the account from Reports or Accounts. If the return is still outstanding, the report stays open. Once the lender records the return, the administrator can retry the report action.

## Deploying PR #39 from the SQL Editor

Apply these migrations in order after the database has the schema from `20261204170000_add_admin_console.sql` and earlier migrations.

1. `20261204190000_add_borrower_ratings.sql`
2. `20261204210000_add_admin_warnings.sql`
3. `20261206120000_protect_moderation_notes_and_active_loans.sql`

Deploy the three together with the frontend that uses them. For a database where the first two migrations have already been applied, run only the final migration. Record SQL Editor deployments in the CLI migration history before a future `db push`.

## Removed listings and borrowing rules

`20261211120000_close_moderation_gaps.sql` tightens three rules:

- A removed listing, or any listing whose owner is suspended, is visible only to its owner, administrators, and students who already requested or discussed it. Its photo follows the same rule, and nobody can start a new conversation about it.
- A trigger on `borrow_requests` rejects new requests without dates and a meetup spot, requests for removed listings or suspended owners' items, and approvals without a return deadline. These rules hold no matter which function writes the row.
- The original `request_item` is no longer callable; use `request_item_with_details`. `update_borrow_request` still handles decline, return, and cancel, while approvals go through `accept_borrow_request`.

## QR handoffs

`20261211150000_add_qr_handoffs.sql` adds `borrow_requests.picked_up_at` and one-time handoff codes, kept in `borrowbuddy_private.handoff_codes`, which no client role can read.

- `create_handoff_code(p_request_id, p_kind)`: `pickup` by the owner before pickup, or `return` by the borrower. Returns a random `token` for the QR link, a 6-digit `code`, and `expires_at` (10 minutes). Creating a new code retires the previous unused one.
- `peek_handoff(p_token)`: what a scanned code is for (item, other student, expiry), for the other student on the loan only.
- `confirm_handoff(p_token)` or `confirm_handoff(p_request_id => …, p_code => …)`: the borrower confirms a pickup (sets `picked_up_at`); the owner confirms a return (runs the normal return). Expected problems come back as `ok = false` with a `message`; five wrong typed codes burn that code.

## Applying migrations with the Supabase CLI

The CLI is a dev dependency of the app. From `barrowbuddy/`, `npm run db -- <command>` runs it against this folder:

```powershell
npm run db -- login
npm run db -- link --project-ref <your-project-ref>
npm run db -- migration list --linked
```

Migrations applied in the SQL editor are not recorded in the CLI's history. Before the first `db push`, mark every migration that is already on the database as applied, or the CLI will try to run it again:

```powershell
npm run db -- migration repair --status applied 20261204070959
```

Then `npm run db -- db push --dry-run` shows what would run, and `npm run db -- db push` applies it.

## Lender and item ratings and leaderboards

`20261206120100_add_ratings_and_leaderboards.sql` extends the borrower ratings already on `main`. Lenders use the existing return prompt to leave one whole-star borrower rating and optional private feedback. The borrower leaderboard includes those ratings immediately, including reviews saved before this migration. Only the borrower can read their written feedback under **My Rating**.

After a return, borrowers can rate the lender and the item from their sent request. Call `submit_rating(p_request_id, p_kind, p_stars)` with `p_kind` set to `lender` or `item`. Each kind accepts 0.5–5 stars in half-star steps, with one editable rating per loan. Students can read the ratings they submitted. Administrators can read individual lender and item ratings.

`get_profile_rating_stats(p_profile_id)` returns separate borrower and lender averages and counts. `get_rating_leaderboard(p_kind, p_limit default 20)` returns the top students for `borrower` or `lender`, up to 50 plus the signed-in student's row when it falls below the cutoff. Both RPCs expose aggregates to verified users and exclude suspended accounts from the results.

Browse sorts by an item's weighted rating when **Top rated** is selected. The item and student rankings weight scores with fewer ratings toward 3.5 stars. The UI shows the plain average and count. Item totals update atomically when ratings are added, edited, or deleted.

After applying the PR #39 migrations, apply `20261206120100_add_ratings_and_leaderboards.sql` through the CLI or SQL Editor. The schema changes are additive. If the frontend goes live first, listings remain available and Browse uses **Newest** until the rating columns are available.

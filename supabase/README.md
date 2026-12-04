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

Students can read only their own profile. To show the owner's name on a listing, call `get_profile_name` with `p_profile_id` set to the item's `owner_id`. Use Supabase Auth to read the signed-in user's institutional email and to set or change their password. Auth stores the password hash separately.

For an optional profile picture, upload a JPEG, PNG, or WebP (up to 5 MiB) to the private `profile-pictures` bucket at `<user-id>/avatar`. Set the file's content type explicitly and use upsert to replace it. After upload, set `profiles.avatar_path` to that same path. To remove it, delete the Storage object and clear `avatar_path`. Verified CIT users can download pictures with an authenticated Storage request. Only the account owner can upload, replace, or remove their picture.

## Reports and system administrators

`reports` stores student reports about a listing (`item_id`) or a student (`reported_user_id`) with a `reason` and optional `details`. Students can insert reports and read only their own; the reporter's identity is not shown to the reported student. Each reporter can have one open report per subject.

A system administrator is a confirmed `cit.edu` account whose `profiles.role` is `admin`. Students cannot change their own role. To promote an account, create it through the app first, then run this in the Supabase SQL editor with the account's user id:

```sql
update public.profiles set role = 'admin' where id = '<user-id>';
```

Administrators see a **Reports** page in the app. `is_admin()` returns whether the signed-in account is an administrator. `review_report(p_report_id, p_status, p_note, p_remove_listing)` sets the status to `open`, `resolved`, or `dismissed`, stores a private note, and can remove the reported listing (declining its pending requests) unless the item is currently on loan.


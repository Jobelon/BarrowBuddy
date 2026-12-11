# Barrow Buddy

Barrow Buddy is a campus lending app for CIT students. It includes item listings, borrow requests with date and meetup details, private conversations, and student account setup.

On Browse, use **Latest** for the newest available listings, **A–Z** to sort by item name, or **Top rated** to sort by rating score. Sorting works with search and category filters and starts on the first page.

## Run locally

Copy `.env.example` to `.env.local` and enter your Supabase project URL and **publishable** key.

```sh
npm install
npm run dev
```

Keep **Confirm Email** enabled in Supabase. Add the app's exact origin with both `/login` and `/reset-password` to the Auth redirect allowlist. For example, if Vite shows `http://localhost:5173`, allow `http://localhost:5173/login` and `http://localhost:5173/reset-password`. Configure email delivery for CIT inboxes before onboarding students.

When hosting the build, serve `index.html` for the app's routes so links to `/signup`, `/forgot-password`, and `/reset-password` load correctly.

Sign-up details are held in the student's own Auth metadata until their CIT email is confirmed and the details are saved to `profiles`. The app then clears the temporary Auth metadata.

Conversations and borrow requests have separate pages. Messages use the private listing conversation tables; request dates, meetup spots, borrower notes, and confirmed return deadlines use the `borrow_requests` table. Apply the migrations in `../supabase/migrations/` before running the app against a new Supabase project.

When an owner accepts or declines a request, the app posts a notice to the borrower in that listing's conversation (with the owner's optional decline note), so the borrower sees it through the chats and unread badges. Opening a conversation on desktop shows it as a floating chat card; the **Chats** button in the bottom-right corner lists and searches recent conversations. On phones, a conversation opens as its own full-screen page, and the on-screen or device Back button returns to the list. Press Enter to send a message and Shift+Enter for a new line. The box icon in a chat's header shows the full listing.

Before a borrow request is sent, the borrower reviews the item, dates, meetup spot, and note. Owners open **Review request** to see the borrower, dates, meetup spot, and note before approving; the return deadline is pre-filled with the borrower's proposed date (or one week out) and can be changed. Borrow requests can be filtered by Pending, On loan, and Past. Students can report a listing or another student from the item details or request details. Reporting needs the `20261204150000_add_reports_and_admin_role.sql` migration.

System administrators get an admin console at `/admin` instead of the student pages: an overview with overdue loans, account search with suspend, restore, and admin access, all listings with removal, reports, and an activity log of every admin action. The console needs `20261204170000_add_admin_console.sql` too. Suspended students see a notice with the reason when they sign in. See `../supabase/README.md` to make the first administrator and to apply migrations with `npm run db`.

The student sidebar shows My listings, Profile, My Rating, and Leaderboards on desktop. On phones, those links are in the Controls menu. Profile groups My Rating and Leaderboards with the ratings summary above the account form. This follows [Nielsen Norman Group’s navigation research](https://www.nngroup.com/articles/hamburger-menus/), which found that visible navigation was easier to discover.

The first keyboard stop in the student and admin workspaces is **Skip to content**. Activating it jumps to the page heading, and in-app navigation moves focus to the destination heading and updates the browser tab title. See W3C’s [skip-link technique](https://www.w3.org/WAI/WCAG22/Techniques/general/G1) and [page title guidance](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html).

**QR handoffs.** In an approved loan's request details, the owner taps **Show pickup code** at the meetup and the borrower scans the QR code with their phone camera (or types the 6-digit code under it). That records the pickup time. When the item comes back, the borrower shows a return code and the owner scans it, which marks the loan returned. Each code works once, expires after 10 minutes, and only works for the other student on that loan. Both screens update live, and each handoff leaves a line in the loan's conversation. **Mark returned** still works without a code. A QR code opens the site it was created on, so to demo from a local server set `VITE_PUBLIC_APP_URL` to the deployed site (a phone can't open your laptop's localhost).

Chats, conversation lists, listing details, and request details show each student's profile picture, falling back to their initial.

```sh
npm run lint
npm run build
```

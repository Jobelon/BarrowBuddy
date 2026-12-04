# Barrow Buddy

Barrow Buddy is a campus lending app for CIT students. It includes item listings, borrow requests with date and meetup details, private conversations, and student account setup.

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

When an owner accepts or declines a request, the app posts a notice to the borrower in that listing's conversation (with the owner's optional decline note), so the borrower sees it through the chat bubble and unread badges. On desktop, the floating chat bubble in the bottom-right corner lists recent conversations; press Enter to send a message and Shift+Enter for a new line.

```sh
npm run lint
npm run build
```

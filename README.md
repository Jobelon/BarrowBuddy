# Barrow Buddy

Barrow Buddy is a campus lending app for CIT students. It helps classmates share items, coordinate pickup, and keep track of return dates.

The goal is to make sharing useful items more convenient, transparent, and organized for everyone involved.

## Vision

Barrow Buddy helps people:

- Find items they need without buying them unnecessarily.
- Lend items with clear ownership and return expectations.
- Keep track of active loans in one place.
- Build trust through simple, responsible sharing.

## App

The Vite app and its local setup instructions are in [`barrowbuddy/`](barrowbuddy/README.md). Supabase schema changes are in [`supabase/migrations/`](supabase/migrations/).

## Current capabilities

- CIT student signup, login, and profile setup.
- Item listings, borrow requests, and return tracking.
- Private listing conversations on their own page, separate from request management.
- Borrow plans with dates, a meetup spot, and an optional note.

## Repository Contents

- [`Docs/PPT/BorrowBuddy.pptx`](Docs/PPT/BorrowBuddy.pptx): initial project presentation.
- [`Names/Belon.md`](Names/Belon.md): contributor information.
- [`Names/Conde.txt`](Names/Conde.txt): contributor information.
- [`Names/Galang.txt`](Names/Galang.txt): contributor information.
- [`Names/Manreal.txt`](Names/Manreal.txt): contributor information.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): contribution and pull request guidance.
- [`.github/`](.github): issue and pull request templates.

## Getting Started

To run the app locally, follow the instructions in [`barrowbuddy/README.md`](barrowbuddy/README.md). To review the original project direction, open the [project presentation](Docs/PPT/BorrowBuddy.pptx).


## Contributing

Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening an issue or pull request.

Use the issue templates to report a bug or propose a feature. For pull requests, describe the change, explain how it was checked, and keep the scope focused.

## License

No license has been selected for this repository yet. Until one is added, the project should not be reused or redistributed without permission from the copyright holder.
# Campus meetup locations

When planning a borrow request, click a building directly on the campus map embedded in the meetup form. The selected roof animates and the building field updates immediately. You can also use the building list. Specify a floor (or “Outside”) and optionally add a room or landmark. The inline map fits the form without internal scrolling, hides the image title and caption, and supports keyboard selection and reduced motion. Review and request details display the selected building on the map. Building, floor, and landmark are saved together in the existing meetup field; older free-text locations remain readable. The map is based on the supplied vicinity reference and is a campus overview rather than live GPS or indoor routing.

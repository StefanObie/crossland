# Prototype: race-day capture for a big field

Throwaway. Never merged. It answers https://github.com/StefanObie/crossland/issues/12. All athletes are invented. Open a file in a browser to run it.

- `index.html`: the version that was chosen. The book is trusted, and two sources of times are compared with each other.
- `v2-marker-cards.html`: rejected. Marker cards and notes at the finish can't be relied on.
- `v1-scan-in-the-lane.html`: rejected. It assumes tags are scanned as athletes finish, but they are pasted in a book and scanned later. Useful again if that changes.

Each file keeps its logic in a `Model` block that doesn't touch the page. Mistake rates and arrival times in the simulations are guesses.

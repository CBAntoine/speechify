---
name: ship
description: Finish a piece of work properly - run the checks, try the change the way a person would use it, have the verifier agent attack it, commit, push, and write a hand-off that separates what was verified from what was not. Use when the person says ship it, finish up, wrap up, or asks whether the work is really done.
---

# Ship

1. **State the claim.** One sentence: what does this work now do that it didn't before? If you can't say it, the work isn't finished.
2. **Run the checks** for every app you changed (`.claude/apps.json` lists them). For anything a page renders, also run that app's build.
3. **Use it.** Start the app and do the thing: load the page in the pre-installed Chromium and screenshot it, call the endpoint, run the command with real arguments. Tests passing is not the same as the feature working.
4. **Attack it.** Give the `verifier` agent the claim from step 1 and the list of changed files, and nothing else. Fix what it breaks. Report what it could not check.
5. **Read your own diff once** (`git diff` against where you started) for leftovers: debug output, commented-out code, invented sample data that looks real, a key.
6. **Commit and push** to the session's branch. Open a pull request only if the person asked for one.
7. **Hand off** in this shape, and keep it short:

   **Verified:** each thing you checked and how ("`npm test`: 90 pass", "loaded /store in Chromium, checkout button opens the form").
   **Not verified:** each thing you could not check and why ("live Stripe payment: no key in this session", "real phone: emulator only").
   **Needs you:** numbered steps in the order to do them, each one small enough to do from a phone, with the exact place to tap or paste. Put the step that unblocks the most first.

   If "Not verified" is empty, check again: almost every app here has a live service or a real device behind it.

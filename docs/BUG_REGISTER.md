# Bug register

| ID | Finding | Status |
|---|---|---|
| B01 | Historical pilot sign-in required a trusted Origin on native requests | Fixed at 03390fa; authenticated API regression passed |
| B02 | Historical web choices had ambiguous accessible names | Fixed at 03390fa; Edge workflow passed |
| B03 | Expo Android release template uses the debug key without release signing configuration | Open release blocker until signing configuration is hardened and the artifact verified |
| B04 | Firebase CLI transitive tools have 19 high and 7 moderate advisory entries | Development-only, tracked for patch verification; production-only npm graph returned zero |

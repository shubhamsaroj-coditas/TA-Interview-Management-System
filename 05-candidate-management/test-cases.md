# Test Cases: Candidate Management

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| CAN-01 | F | Add candidate | TA logged in | Fill form and save | Candidate created with auto-generated unique ID | P1 | Pass |
| CAN-02 | F | Candidate ID format and uniqueness | Several candidates | Create many | IDs follow format and never repeat | P1 | Pass |
| CAN-03 | V | Required fields enforced | None | Submit empty form | Errors on required fields | P1 | Pass |
| CAN-04 | V | Email format validated | None | Enter invalid email | Rejected | P1 | Pass |
| CAN-05 | V | Mobile format validated and normalized | None | Enter +91 98765 43210 and 9876543210 | Treated as same number | P1 | Pass |
| CAN-06 | V | Duplicate email blocked | Candidate exists | Create with same email (different case) | Rejected, existing candidate shown | P1 | Pass |
| CAN-07 | V | Duplicate mobile blocked | Candidate exists | Create with same mobile in a different format | Rejected | P1 | Pass |
| CAN-08 | F | Potential duplicates flagged | Similar name and phone | Create/view candidate | Flagged for review | P2 | Pass |
| CAN-09 | F | Authorized user reviews duplicates | Flagged records | Open review screen | Compare and decide (keep/merge/dismiss) | P2 | Pass |
| CAN-10 | F | Edit candidate | Candidate exists | Change position | Saved; audit log written | P1 | Pass |
| CAN-11 | V | Edit cannot create duplicate | Two candidates | Change email to the other's | Rejected | P1 | Pass |
| CAN-12 | F | View profile | Candidate with interviews | Open profile | Details and interview history shown | P1 | Pass |
| CAN-13 | F | Interview history across rounds | 3 rounds | Open history | All rounds in order with status | P1 | Pass |
| CAN-14 | F | Search by name, email, mobile, ID | Many candidates | Search each | Correct results | P1 | Pass |
| CAN-15 | F | Filter by position, department, source, experience | Mixed data | Apply filters | Correct results | P2 | Pass |
| CAN-16 | F | Pagination and sorting | 30+ candidates | Page and sort | Correct | P2 | Pass |
| CAN-17 | F | Upload resume | Candidate exists | Upload PDF under size limit | Saved and linked | P1 | Pass |
| CAN-18 | V | Resume type restricted | None | Upload .exe renamed .pdf | Rejected (content checked, not only extension) | P1 | Pass |
| CAN-19 | V | Resume size limit | None | Upload over limit | Rejected | P1 | Pass |
| CAN-20 | F | Download resume | Resume exists | Download as TA | File returned unchanged | P1 | Pass |
| CAN-21 | S | Resume access by role | Resume exists | Try download as Reception and unassigned Interviewer | 403 | P1 | Pass |
| CAN-22 | S | Assigned interviewer sees limited data | Interviewer assigned | Open candidate | Name, position, experience, resume only; no email or mobile | P1 | Pass |
| CAN-23 | S | API does not leak hidden fields | Interviewer logged in | Inspect API response | Contact fields absent | P1 | Pass |
| CAN-24 | S | Reception view limited | Reception logged in | Search candidate | Only fields needed for check-in | P2 | Pass |
| CAN-25 | E | Replace resume | Resume exists | Upload new | Old replaced or versioned as designed | P3 | Pass |

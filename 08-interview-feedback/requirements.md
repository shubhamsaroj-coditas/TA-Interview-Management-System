# Interview Feedback Module (Knowledge Base)

## Fields
Candidate Name, Interviewer Name, Interview Round, Technical Skills Rating, Communication Rating, Problem-Solving Rating, Overall Rating, Feedback Comments, Final Recommendation.

## Recommendations
Selected, Rejected, On Hold, Next Round.

## Functional requirements
- Authorized interviewers and panel members submit feedback.
- Feedback kept separately for each interview round.
- Access restricted by role.
- Admin and authorized TA users can view feedback.
- Submission timestamps maintained.

## Business rules
- Only the interviewer or a panel member of that interview can submit, once per person per interview.
- Reception and interviewers not on that interview cannot see feedback.
- Decided: interviewers and panel members see only their own feedback, never other panelists' feedback. Admin and authorized TA users see all feedback.
- Rating scale: 1-5 (confirmed).

## As built

- **Who can submit:** only the lead interviewer or a panel member of that interview, through their linked login, once each. Admin, TA and Reception cannot submit (403). A second submission by the same person is refused (409); there is no edit flow, so the first submission stands.
- **When:** only after the interview is Completed (otherwise 409). The submission time is the server clock; any time sent is ignored and shown in the configured timezone.
- **Fields:** technical, communication, problem-solving and overall ratings, each a whole number from 1 to 5 (the overall rating is entered by the interviewer, not calculated); comments (optional, up to 2000 characters); final recommendation (Selected, Rejected, On Hold, Next Round). Candidate and round come from the interview.
- **Who can read:**
  - Admin and TA: all feedback.
  - An interviewer: only feedback they wrote, in every endpoint and whatever filters or search they send. Another panelist's entry is never returned. Asking for the feedback of an interview they were not on gives 403.
  - Reception: 403 everywhere.
- **Per round:** `GET /api/feedback/candidate/:id` returns feedback grouped by interview round with an average overall rating; Admin and TA see it on the candidate profile.
- **Screens:** the Feedback page. Interviewers see "Waiting for your feedback" (completed interviews they were on without their own feedback, with Give feedback) and "My feedback". Admin and TA see a filterable list (candidate, ID, interviewer, recommendation, submitted date range) with a detail view.
- **Audit:** every submission is logged.
- **Deferred:** notification to the interviewer when feedback is due (module 10); feedback reports (module 09).


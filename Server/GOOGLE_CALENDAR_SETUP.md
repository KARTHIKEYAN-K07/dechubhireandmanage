# Google Calendar and Meet setup

Demo bookings now require an authorized Google Calendar before a booking can be confirmed. The server creates the Calendar event and Meet conference first, then returns the Meet URL on the booking confirmation page and includes it in the guest/admin emails and calendar attachment.

## Google Cloud

1. Select the Google Cloud project whose OAuth client credentials are configured as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
2. Enable **Google Calendar API**.
3. Under **Google Auth Platform → Data Access**, add `https://www.googleapis.com/auth/calendar.events`.
4. Under **Google Auth Platform → Clients**, open the OAuth **Web application** client used by the server. Add this exact redirect URI:

   `https://<backend-host>/api/auth/google-calendar/callback`

   Keep the existing Google sign-in redirect URI as well. If there is no OAuth client in the selected project, create a Web application client and update the server's `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` wherever the server is deployed.
5. If the consent screen is External and in Testing, add the calendar owner as a test user. For production, use an Internal app for the organization's Workspace when appropriate, or complete Google's publishing/verification requirements.

## Server configuration and authorization

Set these server environment values locally and in the production host:

- `GOOGLE_CALENDAR_CALLBACK_URL`: the exact callback URI registered above.
- `GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY`: a base64-encoded random 32-byte key. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and store it as a secret. Keep the same key across deployments; changing it makes the stored Calendar refresh token unreadable.

Deploy the server and client. Sign in to the Dechub admin portal and choose **Connect Google Calendar** on the Talent Requests page. Approve access while signed in to the calendar account that should own demo events. The app stores the refresh token encrypted in MongoDB; it is not returned to the browser.

The admin page displays the connected Google account. New bookings will show a **Join Google Meet** link on the confirmation page and include that link in the client/admin emails. The server fails a booking clearly if Calendar is not connected or Google cannot create a Meet conference.

External OAuth apps left in Testing may have refresh tokens expire after seven days. Complete the production publishing/verification requirements before relying on an External app for ongoing production bookings.

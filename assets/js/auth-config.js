/* Sign in with Google / Facebook: paste your own IDs here.
   Both are public IDs (safe to put in website code). Never put an App SECRET or Client SECRET here.

   googleClientId  -> Google Cloud Console > APIs & Services > Credentials > OAuth client ID (Web application)
                      Authorized JavaScript origins: http://localhost:8080  (and your real domain later)
   facebookAppId   -> developers.facebook.com > My Apps > your app > App settings > Basic > App ID
                      Add "Facebook Login" with App domains: localhost, Site URL: http://localhost:8080/

   Leave a value empty to keep that button showing "not set up yet". Setup steps: README.md. */
window.VH_AUTH = {
  googleClientId: '266165760040-kuhlnfjul9qk329j97acgftam1j5gieb.apps.googleusercontent.com',
  facebookAppId: '2242780669636829',
  facebookApiVersion: 'v21.0'
};

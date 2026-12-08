/* GCash and Maya through PayMongo: paste your own values here.
   Both values are PUBLIC (safe to put in website code). Never put the PayMongo SECRET key (sk_...) here:
   it belongs only in Supabase as the PAYMONGO_SECRET_KEY secret.

   paymongoFunctionUrl -> Supabase dashboard > Edge Functions > paymongo > the function URL
                          (looks like https://YOUR-PROJECT.supabase.co/functions/v1/paymongo)
   supabaseAnonKey     -> Supabase dashboard > Project Settings > API Keys > anon / publishable key
   payMinutes          -> how long a customer has to pay before the order is cancelled and its stock released

   Leave paymongoFunctionUrl empty to keep the demo flow (store QR + payment screenshot). Setup steps: README.md. */
window.VH_PAY = {
  paymongoFunctionUrl: '',
  supabaseAnonKey: '',
  payMinutes: 15
};

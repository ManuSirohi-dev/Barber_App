# BarberConnect (prototype)

A barber booking app. Barbers register with services, prices and hours. Customers pick a barber, choose services and a free time slot, and the barber approves or rejects the request. Includes a new-customer discount and barber coupon codes.

Built with plain JavaScript, [Vite](https://vitejs.dev) and [Firebase](https://firebase.google.com) (email and password accounts + Firestore).

## Folder structure

```
barberconnect/
  public/              Static files copied as they are (favicon)
  src/
    main.js            App screens and logic (customer, barber, coupons)
    firebase.js        Firebase setup, reads values from .env
    utils.js           Small helpers (DOM builder, time and money formatting)
    styles.css         Styling (light and dark, charcoal and gold)
  test/                Automated tests (fake Firebase, no account needed)
  index.html           Page shell
  firestore.rules      Database security rules
  firebase.json        Lets the Firebase CLI deploy the rules
  .env.example         Names of the settings you need
  package.json
  vite.config.js
```

## Run it on your computer

You need [Node.js](https://nodejs.org) (an LTS version).

1. **Create a Firebase project** at console.firebase.google.com.
   - Add a **Web app** and copy its config values.
   - **Authentication**: enable the **Email/Password** sign-in method.
   - **Firestore Database**: create a database in production mode.
2. **Add your settings**: copy `.env.example` to `.env` and fill in the four values.
3. **Publish the security rules**: in Firestore, open the **Rules** tab, paste the contents of `firestore.rules` and click **Publish**.
   (Or, with the Firebase CLI: `npx firebase-tools login`, then `npx firebase-tools deploy --only firestore:rules --project YOUR_PROJECT_ID`.)
4. Install and start:
   ```
   npm install
   npm run dev
   ```
5. Open the address shown (usually http://localhost:5173). `localhost` is already allowed for sign-in.

## Try it (about 3 minutes)

1. Click **New here? Register**, choose **Barber**, enter a name, email and password, then fill in the profile, add services and click **Register**.
2. In the dashboard, add a coupon such as `SAVE10`.
3. Sign out, register a second account as a **Customer** with a different email, and open **Find a barber**.
4. Book: pick services, date and a free slot. A first booking shows the new-customer discount. Try the coupon too.
5. Back as the barber, **Approve** the request. The customer sees the status change to Approved.
6. Try booking the same slot again: it is greyed out. Rejecting or cancelling frees it.

## Accounts and user IDs

- People register with their email and a password (6 or more characters), and choose **Customer** or **Barber**. The account type cannot be changed afterwards, and the rules enforce it.
- The email, stored in lowercase, is the user ID that people see and sign in with. Firebase keeps its own internal ID for each account, and the data is keyed on that, so an email change would not break any records.
- Each account has a profile in the `users` collection (email, name, account type). Barbers see the customer's email on a booking request.
- A verification email is sent when someone registers, and **Forgot password?** sends a reset link. Verification is not required yet.

## Run the tests

```
npm test
```

The tests run the real screens against a fake in-memory Firebase and check: sign-in screen, invalid input, barber and customer registration with email as user ID, duplicate email, wrong and weak passwords, sign out and sign in, booking with the new-customer discount, slot blocking, approval, status shown to the customer, and password reset. They do not test your real Firebase project or the security rules, so do the manual try-it steps above once before sharing the app.

## Deploy to Render (free Static Site)

1. Push this folder to a GitHub repository. `.env` is ignored by git, so your keys stay local.
2. On Render: **New** > **Static Site** > choose the repository.
3. Build command: `npm install && npm run build`
4. Publish directory: `dist`
5. Under **Environment**, add the four `VITE_FIREBASE_...` variables with the same values as your `.env`.
6. After the deploy, add your `yourapp.onrender.com` address in Firebase under **Authentication > Settings > Authorized domains**. Without this, Google sign-in will fail on the live site.

The Firebase web config is not a secret. The security rules in `firestore.rules` are what protect your data, so make sure they are published.

## How the main rules work

- Each 30-minute block of a booking is stored as its own `slots` record with a fixed ID. The database refuses a second record with the same ID, which blocks double booking.
- Customers can read only their own bookings. Barbers can read only requests made to them. Customers can only cancel, and only barbers can approve or reject.
- Coupon codes sit under each barber. A customer can look up a code they type but cannot list a barber's codes.

## Known limits

- Discounts and prices are calculated in the browser. A technical user could alter them. Before taking real payments, move pricing to a server (for example Firebase Cloud Functions).
- Coupons have no usage limits. There are no payments, reminders, reviews or admin approval of barbers yet.
- Anyone can register as a barber. There is no admin approval or email verification requirement yet.
- Slots use 30-minute steps from the barber's opening time.

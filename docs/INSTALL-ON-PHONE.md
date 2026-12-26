# Install Aashraya on a phone, tablet or laptop

Aashraya is a website that installs like an app. There is no app store and no update to download: when the site is updated, everyone has the new version the next time they open it.

You need the **https** address of the site. Today it is **https://aashraya-orcin.vercel.app** (a custom domain such as `https://app.yourdomain.com` can be added in Vercel → Settings → Domains).

## Android (Chrome)
1. Open the address in **Chrome**.
2. Tap **Install** on the box that appears at the bottom. (If you do not see it: Chrome menu ⋮ → **Install app**, or **Add to Home screen**.)
3. Open **Aashraya** from the home screen. It opens full screen, with no address bar.

## iPhone and iPad (Safari)
Apple does not show an install box, so do it by hand. It must be **Safari** (not Chrome).
1. Open the address in Safari.
2. Tap the **Share** button (the square with an arrow).
3. Tap **Add to Home Screen**, then **Add**.

## Laptop (Chrome or Edge)
Click the install icon at the right end of the address bar, then **Install**.

## Good to know
- It needs the internet. Without it you see "You are offline"; nothing private is stored on the phone.
- Sign in with the same login ID and password as on the website.
- To remove it: press and hold the icon, then Uninstall (Android) or Remove App (iPhone).
- Sharing a phone? Sign out when you are done (menu → Sign out).

## For the person who runs the site
- Run `npm run verify:pwa` against the production build to prove the manifest, icons, service worker and offline page work.
- Chrome's own check: open the site, DevTools → Application → Manifest. It should list "Installable".

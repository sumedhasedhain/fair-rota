# Security

Please report a vulnerability through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Do not open a public issue for it.

Only the latest version gets fixes.

What matters most here: anything that sends rota data out of the browser, runs code from an opened file, or shows a broken rule as kept.

How the app is protected: opened files and stored data are validated with size limits, names are never treated as HTML, exported cells cannot start a formula, and the built page has a content security policy that forbids network connections.

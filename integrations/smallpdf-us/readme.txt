=== SmallPDF.us Document Tools ===
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPL-2.0-or-later

Install the ZIP in Plugins > Add New > Upload Plugin and activate it.
Set define('SMALLPDF_US_API_KEY', 'YOUR_KEY'); in wp-config.php before the stop editing line.
Start with a sandbox key and open Tools > SmallPDF.us as an administrator.

== External service ==
Clicking Convert and download sends the selected PDF and applicable watermark text over HTTPS to https://smallpdf.us/api/v1/.
The plugin returns a download without writing a copy to the WordPress media library.
Live API calls may use plan calls or credits. Check https://smallpdf.us/developers/ for limits and pricing.
Server upload and timeout limits may apply.

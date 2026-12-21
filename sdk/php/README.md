# SmallPDF.us PHP SDK 0.1.0

Use PHP 8.1+ with curl and fileinfo. Extract the archive and require SmallPDF.php.
Set SMALLPDF_API_KEY in the server environment. Only use local paths you control.

~~~php
require 'SmallPDF.php';
$client = new \SmallPDFUs\SmallPDF();
$bytes = $client->convert('compress', 'input.pdf', ['target_kb' => 100]);
file_put_contents('output.pdf', $bytes);
$job = $client->submit('merge', ['one.pdf', 'two.pdf']);
$info = $client->status($job['job_id']);
if ($info['status'] === 'completed') {
    file_put_contents('merged.pdf', $client->download($job['job_id']));
}
~~~

Use an operation name without a leading slash and the fields in the API reference.
For a batch pass batch: true to submit, status and download and use batch_id.
Poll every two seconds until a terminal status. Sandbox jobs use the test allowance.
Pass webhook: true to submit to notify the configured receiver. Prepaid requests
accept an optional idempotencyKey. No automatic retries. Catch ApiException for
HTTP errors (getCode() and apiCode) and RuntimeException for transport failures.
Input and output are buffered in memory. Allow sufficient PHP memory for both.
The client accepts at most 100 MiB total. Sandbox limits are 3 files of 2 MiB.

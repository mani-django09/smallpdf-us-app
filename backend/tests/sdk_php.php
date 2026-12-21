<?php
require __DIR__ . '/../../sdk/php/SmallPDF.php';
$api = new \SmallPDFUs\SmallPDF(null, $argv[1]);
$paths = [$argv[2], $argv[2]];
if (!str_starts_with($api->convert('merge', $paths), '%PDF')) throw new Exception('Expected PDF');
try {
    $api->convert('rotate', $argv[2]);
    throw new Exception('Expected denied operation');
} catch (\SmallPDFUs\ApiException $error) {
    if ($error->apiCode !== 'OPERATION_DENIED') throw $error;
}
foreach ([false, true] as $batch) {
    $job = $api->submit('merge', $paths, $batch ? ['groups' => '2'] : [], $batch);
    $id = $job[$batch ? 'batch_id' : 'job_id'];
    for ($i = 0; $i < 50; $i++) {
        $info = $api->status($id, $batch);
        if ($info['finished_at']) break;
        usleep(200000);
    }
    if (!$info['sandbox'] || !str_starts_with($api->download($id, $batch), $batch ? 'PK' : '%PDF')) {
        throw new Exception('Expected sandbox output');
    }
}

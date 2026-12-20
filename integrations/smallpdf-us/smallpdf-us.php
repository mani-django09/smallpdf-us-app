<?php
/**
 * Plugin Name: SmallPDF.us Document Tools
 * Description: Convert an uploaded PDF from Tools using your server-side SmallPDF.us API key.
 * Version: 1.0.0
 * Requires PHP: 7.4
 * License: GPL-2.0-or-later
 */
defined('ABSPATH') || exit;

function smallpdf_us_operations() {
    return array(
        'compress' => array('Compress PDF', 'pdf', 'application/pdf'),
        'ocr-pdf' => array('Searchable PDF (English)', 'pdf', 'application/pdf'),
        'pdf-to-text' => array('Extract text', 'txt', 'text/plain'),
        'pdf-to-excel' => array('Extract tables', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
        'watermark-pdf' => array('Watermark PDF', 'pdf', 'application/pdf'),
        'workflows' => array('Watermark and compress', 'pdf', 'application/pdf'),
    );
}

add_action('admin_menu', function () {
    add_management_page('SmallPDF.us', 'SmallPDF.us', 'manage_options', 'smallpdf-us', 'smallpdf_us_screen');
});

function smallpdf_us_screen() {
    if (!current_user_can('manage_options')) return;
    echo '<div class="wrap"><h1>SmallPDF.us Document Tools</h1>';
    if (!defined('SMALLPDF_US_API_KEY') || !SMALLPDF_US_API_KEY) {
        echo '<p>Set <code>SMALLPDF_US_API_KEY</code> in wp-config.php, above the stop editing line. <a href="https://smallpdf.us/account/api/#keys">Create a key</a>.</p></div>';
        return;
    }
    $sandbox = strpos(SMALLPDF_US_API_KEY, 'sk_test_') === 0;
    ?>
    <p><?php echo $sandbox ? 'Sandbox · 2 MiB maximum per file.' : 'Live · 10 MiB maximum. Successful conversions use your plan or credits.'; ?></p>
    <p>Clicking Convert sends the selected file to SmallPDF.us for processing. Only upload documents you have permission to share.</p>
    <form action="<?php echo esc_url(admin_url('admin-post.php')); ?>" method="post" enctype="multipart/form-data">
        <input type="hidden" name="action" value="smallpdf_us_convert">
        <?php wp_nonce_field('smallpdf_us_convert'); ?>
        <p><label>PDF file <input type="file" name="document" accept=".pdf" required></label></p>
        <p><label>Operation <select name="operation">
        <?php foreach (smallpdf_us_operations() as $id => $config) : ?>
            <option value="<?php echo esc_attr($id); ?>"><?php echo esc_html($config[0]); ?></option>
        <?php endforeach; ?>
        </select></label></p>
        <p><label>Watermark (when applicable) <input type="text" name="mark" value="CONFIDENTIAL" maxlength="100" pattern="[ -~]+"></label></p>
        <?php submit_button('Convert and download'); ?>
    </form></div>
    <?php
}

function smallpdf_us_request($operation, $bytes, $mark) {
    $boundary = 'smallpdf-' . wp_generate_uuid4();
    $body = "--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"document.pdf\"\r\nContent-Type: application/pdf\r\n\r\n" . $bytes . "\r\n";
    if (in_array($operation, array('watermark-pdf', 'workflows'), true)) {
        $body .= "--$boundary\r\nContent-Disposition: form-data; name=\"text\"\r\n\r\n" . $mark . "\r\n";
    }
    $url = 'https://smallpdf.us/api/v1/' . $operation;
    if ($operation === 'workflows') $url .= '?steps=watermark-pdf,compress';
    return wp_remote_post($url, array(
        'headers' => array('X-API-Key' => SMALLPDF_US_API_KEY, 'Content-Type' => 'multipart/form-data; boundary=' . $boundary),
        'timeout' => 120, 'redirection' => 0, 'body' => $body, 'data_format' => 'body',
    ));
}

add_action('admin_post_smallpdf_us_convert', function () {
    if (!current_user_can('manage_options')) wp_die('Access denied.', '', array('response' => 403));
    check_admin_referer('smallpdf_us_convert');
    if (!defined('SMALLPDF_US_API_KEY') || !SMALLPDF_US_API_KEY) wp_die('Configure your API key first.');
    $operations = smallpdf_us_operations();
    $op = sanitize_key(wp_unslash($_POST['operation'] ?? ''));
    if (!isset($operations[$op])) wp_die('Select a supported operation.');
    $file = $_FILES['document'] ?? array();
    $limit = strpos(SMALLPDF_US_API_KEY, 'sk_test_') === 0 ? 2 : 10;
    if (($file['error'] ?? 1) !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name']) ||
        filesize($file['tmp_name']) > $limit * 1048576) wp_die('Check the PDF upload and size.');
    $bytes = file_get_contents($file['tmp_name']);
    if (!$bytes || strpos($bytes, '%PDF-') !== 0) wp_die('Select a valid PDF.');
    $mark = sanitize_text_field(wp_unslash($_POST['mark'] ?? '')) ?: 'CONFIDENTIAL';
    if (!preg_match('/^[ -~]{1,100}$/D', $mark)) wp_die('Use up to 100 printable ASCII characters.');
    $response = smallpdf_us_request($op, $bytes, $mark);
    if (is_wp_error($response)) wp_die('Connection failed. Check API request logs before retrying.');
    $status = wp_remote_retrieve_response_code($response);
    $type = trim(explode(';', wp_remote_retrieve_header($response, 'content-type'))[0]);
    $result = wp_remote_retrieve_body($response);
    if ($status !== 200 || $type !== $operations[$op][2] || $result === '') {
        wp_die(esc_html('Conversion failed (HTTP ' . intval($status) . '). Check the API console request logs.'));
    }
    nocache_headers();
    header('X-Content-Type-Options: nosniff');
    header('Content-Type: ' . $type);
    header('Content-Disposition: attachment; filename="converted.' . $operations[$op][1] . '"');
    echo $result;
    exit;
});

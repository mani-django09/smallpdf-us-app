<?php
declare(strict_types=1);

namespace SmallPDFUs;

final class ApiException extends \RuntimeException
{
    public function __construct(int $httpStatus, public readonly string $apiCode, string $message)
    {
        parent::__construct($message, $httpStatus);
    }
}

final class SmallPDF
{
    private string $key;

    public function __construct(?string $key = null, private string $base = 'https://smallpdf.us/api/v1')
    {
        $this->key = $key ?? (string)getenv('SMALLPDF_API_KEY');
        if (!preg_match('/^[!-~]+$/D', $this->key)) {
            throw new \InvalidArgumentException('Set SMALLPDF_API_KEY on your server.');
        }
        if (!preg_match('~^(?:https://[a-zA-Z0-9.-]+|http://127\.0\.0\.1)(?::\d+)?/api/v1$~D', $base)) {
            throw new \InvalidArgumentException('Expected a trusted HTTPS API base.');
        }
    }

    public function __debugInfo(): array
    {
        return ['base' => $this->base];
    }

    public function convert(string $operation, string|array $paths, array $fields = [], ?string $idempotencyKey = null): string
    {
        return $this->upload($operation, $paths, $fields, '', $idempotencyKey);
    }

    public function submit(string $operation, string|array $paths, array $fields = [], bool $batch = false,
        bool $webhook = false, ?string $idempotencyKey = null): array
    {
        $query = '?async=true' . ($webhook ? '&webhook=true' : '');
        if (str_starts_with($this->key, 'sk_test_')) {
            $query .= '&sandbox_jobs=true';
        }
        $data = $this->upload($operation, $paths, $fields, $query, $idempotencyKey, $batch);
        return json_decode($data, true, 512, JSON_THROW_ON_ERROR);
    }

    public function status(string $id, bool $batch = false): array
    {
        return json_decode($this->request($this->path($id, $batch)), true, 512, JSON_THROW_ON_ERROR);
    }

    public function download(string $id, bool $batch = false): string
    {
        return $this->request($this->path($id, $batch) . '/result');
    }

    private function path(string $id, bool $batch): string
    {
        if (!preg_match('/^[a-zA-Z0-9_-]+$/D', $id)) {
            throw new \InvalidArgumentException('Invalid job ID.');
        }
        return ($batch ? '/batches/' : '/jobs/') . $id;
    }

    private function upload(string $operation, string|array $paths, array $fields, string $query,
        ?string $token, bool $batch = false): string
    {
        if (!preg_match('/^[a-z][a-z0-9-]*$/D', $operation)) {
            throw new \InvalidArgumentException('Invalid operation.');
        }
        $files = (array)$paths;
        $multi = $batch || in_array($operation, ['merge', 'jpg-to-pdf', 'png-to-pdf'], true);
        if (!$files || (!$multi && count($files) !== 1) || count($files) > 100) {
            throw new \InvalidArgumentException('Unexpected number of files.');
        }
        $boundary = bin2hex(random_bytes(24));
        $part = "--$boundary\r\nContent-Disposition: form-data; name=";
        $body = '';
        foreach ($fields as $name => $value) {
            if (!preg_match('/^[a-z][a-z0-9_]*$/D', (string)$name) || !is_scalar($value) || in_array($name, ['file', 'files'], true)) {
                throw new \InvalidArgumentException('Expected scalar multipart fields.');
            }
            $body .= $part . "\"$name\"\r\n\r\n$value\r\n";
        }
        $name = $multi ? 'files' : 'file';
        $total = 0;
        foreach (array_values($files) as $i => $path) {
            if (!is_string($path) || str_contains($path, '://') || !is_file($path) || !is_readable($path)) {
                throw new \InvalidArgumentException('Expected a readable local file.');
            }
            $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
            $total += filesize($path);
            if (!preg_match('/^[a-z0-9]{1,10}$/D', $ext) || $total > 104857600) {
                throw new \InvalidArgumentException('Expected a file extension and at most 100 MiB total.');
            }
            $bytes = file_get_contents($path);
            if ($bytes === false || $bytes === '') throw new \RuntimeException('Cannot read input.');
            $mime = (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) ?: 'application/octet-stream';
            $body .= $part . "\"$name\"; filename=\"input$i.$ext\"\r\nContent-Type: $mime\r\n\r\n";
            $body .= $bytes . "\r\n";
        }
        $headers = ["Content-Type: multipart/form-data; boundary=$boundary"];
        if ($token !== null) {
            if (!preg_match('/^[!-~]{1,128}$/D', $token)) throw new \InvalidArgumentException('Invalid idempotency key.');
            $headers[] = 'Idempotency-Key: ' . $token;
        }
        return $this->request(($batch ? '/batches/' : '/') . $operation . $query, $headers, $body . "--$boundary--\r\n");
    }

    private function request(string $path, array $headers = [], ?string $body = null): string
    {
        $ch = curl_init($this->base . $path);
        $headers[] = 'X-API-Key: ' . $this->key;
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 15, CURLOPT_TIMEOUT => 300, CURLOPT_HTTPHEADER => $headers]);
        if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        $data = curl_exec($ch);
        if ($data === false) throw new \RuntimeException(curl_error($ch));
        $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        if ($status < 200 || $status >= 300) {
            $error = json_decode($data, true);
            throw new ApiException($status, $error['code'] ?? 'HTTP_ERROR', $error['error'] ?? 'API request failed.');
        }
        return $data;
    }
}

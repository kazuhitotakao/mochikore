<?php

namespace App\Services;

use App\Enums\PhotoReadingMode;
use App\Exceptions\PhotoReadingFailedException;
use App\Models\AiRequest;
use Closure;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Log;
use Laravel\Ai\Files\Image;
use Laravel\Ai\Responses\Data\FinishReason;
use SensitiveParameter;
use Throwable;

/**
 * 外部のAI（Anthropic の Claude）で写真を読み取る（F-53・D-310）。ふだんの読み取りと「くわしく読む」で、モデルを使い分ける（D-311）。
 * 送るのは、切り抜いた写真1枚と、読み取りの指示（PhotoReadingAgent）だけ。
 */
class AnthropicPhotoReader implements PhotoReader
{
    // 答えを待つ長さ。窓口（55秒）より先にあきらめて、読み取れなかったことを画面へ返せるようにする（D-310）
    private const TIMEOUT_SECONDS = 45;

    // D-309：1回の費用の見込みに使う量。写真36枚で測った最大（入力5,958・出力2,077）より多めにする
    private const ESTIMATED_INPUT_TOKENS = 7_000;

    private const ESTIMATED_OUTPUT_TOKENS = 3_000;

    /**
     * キーと単価がそろっているか。キーがなければ必ず失敗し、単価がなければ費用を数えられないので、どちらも使えないことにする（D-309）。
     */
    public static function isConfigured(): bool
    {
        $rates = [config('photo_reading.yen_per_usd'), ...Arr::flatten(config('photo_reading.models'))];

        return filled(config('ai.providers.anthropic.key')) && ! in_array(null, $rates, true);
    }

    public function provider(): string
    {
        return PhotoReadingAccess::ANTHROPIC_READER;
    }

    public function model(PhotoReadingMode $mode): string
    {
        return $this->settings($mode)['name'];
    }

    public function isCounted(): bool
    {
        return true;
    }

    public function estimatedCostYen(PhotoReadingMode $mode): float
    {
        return $this->costYen($mode, self::ESTIMATED_INPUT_TOKENS, self::ESTIMATED_OUTPUT_TOKENS);
    }

    public function read(#[SensitiveParameter] string $jpeg, PhotoReadingMode $mode, Closure $recordUsage): array
    {
        $this->extendTimeLimit();

        try {
            $response = (new PhotoReadingAgent)->prompt(
                PhotoReadingAgent::REQUEST,
                attachments: [Image::fromBase64(base64_encode($jpeg), 'image/jpeg')],
                provider: $this->provider(),
                model: $this->model($mode),
                timeout: self::TIMEOUT_SECONDS,
            );
        } catch (Throwable $e) {
            $error = $this->errorResponse($e);
            $type = $error?->json('error.type');
            $type = is_string($type) ? $type : null;
            if ($type !== null) {
                // エラーの答えが届いた回は、費用がかからない。つながらない・時間切れの回は分からないので、見込みの額で数える（D-309）
                $recordUsage(null, null, 0);
            }
            // 例外の文・元の例外には写真や答えが入ることがあるので、種類だけを残す（D-310）
            $this->logFailure(class_basename($e), $error?->status(), $type);

            throw new PhotoReadingFailedException;
        }

        $usage = $response->usage;
        // 使用量が届いていなければ0円と数えず、見込みの額で数える
        if ($usage->inputTokens > 0) {
            $recordUsage($usage->inputTokens, $usage->outputTokens, $this->costYen($mode, $usage->inputTokens, $usage->outputTokens));
        }

        // 途中で切れた・断られた・決めた形にならなかった答えは使わない。費用はかかっているので、上で記録しておく
        $finishReason = $response->steps->last()?->finishReason;
        if ($finishReason !== FinishReason::Stop) {
            $this->logFailure($finishReason?->value);

            throw new PhotoReadingFailedException;
        }

        return $response->structured;
    }

    /**
     * 公開先の PHP は、待っている時間も含めて30秒で打ち切るので、答えを待てる長さまで延ばす。
     * 延ばす長さは「読み取り中」とみなす長さに合わせ、次の読み取りを受け付けた後まで動き続けないようにする。
     * 制限のない所（テスト・コマンド）では、逆に制限を付けてしまわないよう変えない。
     */
    private function extendTimeLimit(): void
    {
        $limit = (int) ini_get('max_execution_time');
        if ($limit > 0 && $limit < AiRequest::PROCESSING_SECONDS) {
            set_time_limit(AiRequest::PROCESSING_SECONDS);
        }
    }

    /**
     * AIの会社から届いたエラーの答え。届く前の失敗（つながらない・時間切れ）なら null。
     */
    private function errorResponse(#[SensitiveParameter] Throwable $e): ?Response
    {
        // laravel/ai は、残高不足や混雑などの分かっている失敗を、自分の例外に包んで投げる
        $cause = $e instanceof RequestException ? $e : $e->getPrevious();

        return $cause instanceof RequestException ? $cause->response : null;
    }

    private function logFailure(?string $reason, ?int $status = null, ?string $type = null): void
    {
        Log::warning('写真を読み取れませんでした（AI）', ['reason' => $reason, 'status' => $status, 'type' => $type]);
    }

    private function costYen(PhotoReadingMode $mode, int $inputTokens, int $outputTokens): float
    {
        $model = $this->settings($mode);
        $usd = ($inputTokens * $model['input_usd'] + $outputTokens * $model['output_usd']) / 1_000_000;

        return $usd * config('photo_reading.yen_per_usd');
    }

    /**
     * @return array{name: string, input_usd: float, output_usd: float}
     */
    private function settings(PhotoReadingMode $mode): array
    {
        return config('photo_reading.models')[match ($mode) {
            PhotoReadingMode::Normal => 'normal',
            PhotoReadingMode::Detailed => 'detailed',
        }];
    }
}

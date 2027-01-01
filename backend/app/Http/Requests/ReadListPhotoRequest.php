<?php

namespace App\Http\Requests;

use App\Enums\PhotoReadingMode;
use App\Models\AiRequest;
use Closure;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * API-99 写真に書いてある項目を読み取る（F-53、SC-22-2〜5、V-50）。
 * 画面が、枠の中だけを JPEG に作り直して送る。サーバーでは作り直さず、保存もしない（D-310）。
 */
class ReadListPhotoRequest extends FormRequest
{
    use ReadsJpegDataUrl;

    // 確かめた写真の中身。photo() で読む
    private ?string $image = null;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // V-50：形の違いは中身を開く前に止め、大きすぎる文字を読み解かない
            'photo' => ['bail', 'required', 'string', 'max:'.self::maxDataUrlLength(AiRequest::MAX_PHOTO_BYTES), $this->checkPhoto(...)],
            // D-311：「くわしく読む」。省略はふだんの読み取り
            'is_detailed' => ['bail', 'sometimes', 'required', 'boolean:strict'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'photo.required' => __('validation.photo.required'),
            'photo.*' => __('validation.photo.invalid'),
            'is_detailed.*' => __('validation.photo.mode'),
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // C-03：写真と読み方のほか（リストのIDや名前など）は受け取らない。読み取る側へ送るのは写真だけにする（D-310）
            foreach (array_diff(array_keys($this->getInputSource()->all()), ['photo', 'is_detailed']) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }
        }];
    }

    /**
     * 確かめ終えた写真の中身（JPEG のバイト列）。
     */
    public function photo(): string
    {
        return $this->image ?? '';
    }

    /**
     * ふだんの読み取りか、「くわしく読む」か（D-311）。
     */
    public function mode(): PhotoReadingMode
    {
        return $this->validated('is_detailed', false) ? PhotoReadingMode::Detailed : PhotoReadingMode::Normal;
    }

    /**
     * V-50：JPEG の data URL で、中身が2.5MBまで、長い辺が2,000pxまで。
     *
     * @param  Closure(string): void  $fail
     */
    private function checkPhoto(string $attribute, mixed $value, Closure $fail): void
    {
        $image = $this->readJpeg($value, AiRequest::MAX_PHOTO_BYTES);
        if ($image === null || max($image['width'], $image['height']) > AiRequest::MAX_PHOTO_SIDE) {
            $fail(__('validation.photo.invalid'));

            return;
        }

        $this->image = $image['bytes'];
    }
}

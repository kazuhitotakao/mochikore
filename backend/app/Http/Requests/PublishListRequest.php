<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * API-14 一般公開する。V-07：表示名を公開するか（任意、省略は公開しない）、V-45・D-82：付けるタグ（任意、省略はタグなし）。
 */
class PublishListRequest extends FormRequest
{
    use ValidatesTags;

    private const FIELDS = ['show_display_name', 'tags'];

    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, array<mixed>>
     */
    public function rules(): array
    {
        return [
            'show_display_name' => ['bail', 'sometimes', 'required', 'boolean:strict'],
            ...$this->tagRules('sometimes'),
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'show_display_name.required' => __('validation.public_display_name.choice'),
            'show_display_name.boolean' => __('validation.public_display_name.choice'),
            ...$this->tagMessages(),
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // C-03：定義していない項目は受け付けない
            foreach (array_diff(array_keys($this->getInputSource()->all()), self::FIELDS) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }
        }];
    }
}

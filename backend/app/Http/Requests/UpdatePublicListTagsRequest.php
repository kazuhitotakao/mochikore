<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * API-96 公開した後に、本人がタグを置き換える（V-45・D-82）。今のタグを全部、選んだ順に送る。
 */
class UpdatePublicListTagsRequest extends FormRequest
{
    use ValidatesTags;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, array<mixed>>
     */
    public function rules(): array
    {
        return $this->tagRules('present');
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return $this->tagMessages();
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // C-03：定義していない項目は受け付けない
            foreach (array_diff(array_keys($this->getInputSource()->all()), ['tags']) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }
        }];
    }
}

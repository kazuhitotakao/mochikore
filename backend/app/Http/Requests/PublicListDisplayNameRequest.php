<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/** D-32・V-07：公開する名前は本人の表示名から読み、本文では公開するかだけを受け取る。 */
class PublicListDisplayNameRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return ['show_display_name' => ['bail', 'sometimes', 'required', 'boolean:strict']];
    }

    public function messages(): array
    {
        return [
            'show_display_name.required' => __('validation.public_display_name.choice'),
            'show_display_name.boolean' => __('validation.public_display_name.choice'),
        ];
    }

    public function after(): array
    {
        return [function (Validator $validator) {
            $sent = array_keys($this->getInputSource()->all());
            if ($this->isMethod('PATCH') && ! in_array('show_display_name', $sent, true)) {
                $validator->errors()->add('_form', __('validation.no_changes'));
            }

            foreach (array_diff($sent, ['show_display_name']) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }
        }];
    }
}

<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * API-97 チェックの履歴を1件消す（D-283）。消す履歴は URL で決まり、本文は uncheck だけ。
 */
class DeleteItemCheckRequest extends FormRequest
{
    use RejectsEmptyOrUndefinedFields;

    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        // V-47・V-09：項目のチェックも外すと画面で確かめたか。0/1や文字列を真偽値へ変換しない（C-02）
        return ['uncheck' => ['bail', 'required', 'boolean:strict']];
    }

    protected function editableFields(): array
    {
        return ['uncheck'];
    }
}

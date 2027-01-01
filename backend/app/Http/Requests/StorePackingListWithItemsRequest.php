<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Validation\Validator;

/**
 * API-100 写真から読み取って選んだ項目で、新しいリストを作る（F-53、D-308、V-51）。
 * リスト名・カテゴリー・説明文・くり返し使うリストの条件は、リストの作成（API-06）と同じ。
 */
class StorePackingListWithItemsRequest extends StorePackingListRequest
{
    use ValidatesPhotoItems;

    private const LIST_FIELDS = ['title', 'category_id', 'description', 'is_recurring'];

    protected function prepareForValidation(): void
    {
        parent::prepareForValidation();

        $this->normalizePhotoItemMemos();
    }

    /**
     * V-51：ここでは形と長さだけを確かめる。本人の読み取りか・登録済みか・リストの件数は、
     * 本人の行をロックした後に PhotoReadingRegistrationService で確かめる。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [...parent::rules(), ...$this->photoItemRules()];
    }

    /**
     * @return array<string, string>
     */
    public function attributes(): array
    {
        return $this->photoItemAttributes();
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return $this->photoItemMessages();
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            $this->rejectUndefinedFields($validator, $this->getInputSource()->all(), [...self::LIST_FIELDS, ...self::PHOTO_FIELDS]);
            $this->validatePhotoItems($validator, __('validation.paste_items.empty'));
        }];
    }
}

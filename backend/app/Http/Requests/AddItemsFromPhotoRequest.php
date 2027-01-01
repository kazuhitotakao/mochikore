<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * API-101 写真から読み取って選んだ項目を、今あるリストへ足す（F-53、D-307・D-308、V-52）。
 * 新しく足す項目とグループは API-100（V-51）、今ある項目を使う分は一括追加（API-34、V-12）と同じ条件。
 */
class AddItemsFromPhotoRequest extends FormRequest
{
    use ValidatesPhotoItems, ValidatesReusedItems;

    private const REUSED_FIELDS = ['item_ids', 'item_last_checked_ats', 'unhide_item_ids'];

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->normalizePhotoItemMemos();
    }

    /**
     * ここでは形だけを確かめる。今あるものと合わせたグループの数・項目の数・このリストの項目かは、
     * 親リストをロックした後に確かめる。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [...$this->photoItemRules(), ...$this->reusedItemRules()];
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
        return [...$this->photoItemMessages(), ...$this->reusedItemMessages()];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            $this->rejectUndefinedFields($validator, $this->getInputSource()->all(), [...self::PHOTO_FIELDS, ...self::REUSED_FIELDS]);
            // V-52：新しい項目と、今ある項目を使う分を合わせて1件以上。今ある項目だけでもよい
            $this->validatePhotoItems(
                $validator,
                in_array($this->input('item_ids'), [null, []], true) ? __('validation.custom.saved_item_ids.required') : null,
            );
            $this->validateReusedItems($validator);
        }];
    }
}

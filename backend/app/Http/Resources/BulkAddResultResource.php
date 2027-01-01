<?php

namespace App\Http\Resources;

use App\Models\PackingList;
use App\Models\PackingListItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * 項目をまとめて足した結果。一括追加（API-34）と、写真から足す API-101 で共有する。
 * 中身は PackingListItemService の addFromSaved・addFromPhoto が返す。
 */
class BulkAddResultResource extends JsonResource
{
    /**
     * @param  array<string, mixed>  $result
     */
    public function __construct(array $result, private PackingList $list)
    {
        parent::__construct($result);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        // D-223：足した人も返し、足した直後から表示名を出せるようにする
        $this->list->loadMemberNames();

        return [
            'grouping_revision' => $this->resource['grouping_revision'],
            // D-172：作ったグループだけ。同じ名前の今あるグループに足したときは入らない（API-74 と同じ）
            'groups' => PackingListGroupResource::collection($this->resource['groups'])->resolve($request),
            'items' => $this->items($this->resource['items'], $request),
            // D-270：戻す持ち物として送った ID のすべて（表示順）。送らなければ []。
            // D-280：見た後に買われていて戻さなかった持ち物は、チェック済みのまま入る（画面が新しい記録に替える）
            'unchecked_items' => $this->items($this->resource['unchecked_items'], $request),
            // D-285：この通信で実際に戻した持ち物と、戻す前の状態。画面の「元に戻す」は、この状態へ戻す
            // （画面が見ていた状態は古いかもしれないので、Laravel が見た状態を返す）
            'reused_items' => $this->resource['reused_items'],
            // D-293：この通信で再表示したグループと、再表示する前の状態。画面は、戻した持ち物のほかを個別に隠したものとして出し、
            // 取り消すときに API-11 の reopened_group でそのまま送り返す
            'reopened_groups' => $this->resource['reopened_groups'],
            // D-285・D-293：隠れていて（ほかのメンバーがグループごと隠したときも）、戻さなかった持ち物
            'hidden_item_ids' => $this->resource['hidden_item_ids'],
        ];
    }

    /**
     * @param  Collection<int, PackingListItem>  $items
     * @return array<int, mixed>
     */
    private function items(Collection $items, Request $request): array
    {
        return PackingListItemResource::collection(
            $items->map(fn (PackingListItem $item) => (new PackingListItemResource($item))->withMemberNames($this->list)),
        )->resolve($request);
    }
}

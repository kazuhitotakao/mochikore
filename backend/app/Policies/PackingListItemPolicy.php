<?php

namespace App\Policies;

use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Auth\Access\Response;

class PackingListItemPolicy
{
    /**
     * 項目の名前・メモ・チェックの変更（API-11）、削除（API-12）、戻す（API-25）、グループにする（API-75）。
     * D-119：所有者と共同編集のメンバーができる。
     * D-236：ほかのメンバーの「自分だけ」のグループの項目は、存在しない項目と同じ404にして、あることを知らせない。
     */
    public function editContents(User $user, PackingListItem $item): Response
    {
        return $item->packingList->isAccessibleBy($user) && $item->isVisibleTo($user)
            ? Response::allow()
            : Response::denyAsNotFound();
    }
}

<?php

namespace App\Policies;

use App\Models\PackingListGroup;
use App\Models\User;
use Illuminate\Auth\Access\Response;

class PackingListGroupPolicy
{
    /**
     * グループの名前・種類・共有の変更（API-44）、空のグループのチェック（API-42）、項目にする（API-76）。
     * D-119：所有者と共同編集のメンバーができる。
     * D-236：ほかのメンバーの「自分だけ」のグループは、存在しないグループと同じ404にして、あることを知らせない。
     * D-260：削除した（一時削除中の）リストのグループも404にする（リストを読めないので null になる）。
     */
    public function editContents(User $user, PackingListGroup $group): Response
    {
        return $group->packingList?->isAccessibleBy($user) && $group->isVisibleTo($user)
            ? Response::allow()
            : Response::denyAsNotFound();
    }
}

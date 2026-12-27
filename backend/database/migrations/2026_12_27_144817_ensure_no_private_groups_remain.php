<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // D-282：「自分だけ」のグループ（D-236）をやめ、API がほかのメンバーへ隠す処理をなくした。
        // 「自分だけ」のグループが残ったままこの版を入れると、その中身がほかのメンバーに見えてしまうので、
        // 残っていたらここで止める（何も変えない。公開先では、この版への切り替えが止まり、前の版のまま動き続ける）。
        // 公開先は0件と確かめてあり（2026-12-27）、移す処理は作っていない。
        // 本人だけの版（packing_list_private_revisions）の数字は中身ではなく、もう読まないので、残っていても止めない。
        $groups = DB::table('packing_list_groups')->whereNotNull('private_user_id')->count();
        if ($groups > 0) {
            throw new RuntimeException(
                "「自分だけ」のグループが{$groups}件残っています。"
                .'この版を入れる前に、前の版の画面で本人が中身を移すか、グループを片付けてください（D-282）。'
            );
        }
    }

    public function down(): void
    {
        // 確かめるだけなので、戻すものはない
    }
};

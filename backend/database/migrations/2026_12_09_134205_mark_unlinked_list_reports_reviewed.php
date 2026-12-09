<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * D-201：D-196 の移行のときに公開をやめていたリストへの通報は、公開IDを持たず通知（D-47）から外れている。
     * もう公開されておらず取り下げ（D-197）の対象もないので、未確認のまま残さず確認済みにする（通報の記録は消さない）。
     */
    public function up(): void
    {
        DB::table('list_reports')
            ->whereNull('public_list_id')
            ->whereNull('reviewed_at')
            ->update(['reviewed_at' => now()]);
    }

    /**
     * 確認済みにした通報と、もとから確認済みだった通報を見分けられないので、戻さない。
     */
    public function down(): void
    {
        //
    }
};

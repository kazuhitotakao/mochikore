<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // D-282：やめた「自分だけ」のグループ（D-236）の列と、本人だけの版の表を消す。
        // 持ち主の記録が残ったまま列を消すと、誰のものだったかが分からなくなるので、残っていたら何も消さずに止める。
        // 本人だけの版は数字だけで中身がなく、もう読まないので、残っていても一緒に消す
        $groups = DB::table('packing_list_groups')->whereNotNull('private_user_id')->count();
        if ($groups > 0) {
            throw new RuntimeException("「自分だけ」のグループが{$groups}件残っているため、列と表を消しませんでした（D-282）。");
        }

        // MySQL の表の変更はトランザクションで戻せない。上の確認で使う列を最後に消し、途中で失敗してもやり直せるようにする
        Schema::dropIfExists('packing_list_private_revisions');
        Schema::table('packing_list_groups', function (Blueprint $table) {
            $table->dropConstrainedForeignId('private_user_id');
        });
    }

    /**
     * 列と表の形だけを戻す。消した本人だけの版の数字は戻らない。
     */
    public function down(): void
    {
        Schema::table('packing_list_groups', function (Blueprint $table) {
            $table->foreignId('private_user_id')->nullable()->after('packing_list_id')->constrained('users')->cascadeOnDelete();
        });
        Schema::create('packing_list_private_revisions', function (Blueprint $table) {
            $table->foreignId('packing_list_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('revision')->default(0);
            $table->primary(['packing_list_id', 'user_id']);
        });
    }
};

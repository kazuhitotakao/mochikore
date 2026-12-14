<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('packing_list_groups', function (Blueprint $table) {
            // D-236：共同編集のリストで「自分だけ」にしたグループの持ち主。null は「みんなで共有」。
            // 退会したらグループも消す（CASCADE）。中の項目は未分類（共有）へ移さないよう、退会の処理で先に消す
            $table->foreignId('private_user_id')->nullable()->after('packing_list_id')->constrained('users')->cascadeOnDelete();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('packing_list_groups', function (Blueprint $table) {
            $table->dropConstrainedForeignId('private_user_id');
        });
    }
};

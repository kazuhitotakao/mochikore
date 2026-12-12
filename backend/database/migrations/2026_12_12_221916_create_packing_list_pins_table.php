<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // D-218：自分のリスト一覧（SC-05）で、利用者がピン留めしたリスト。共同編集のリストも人ごとに持ち、
        // ほかのメンバーの一覧は変えない。行があればピン留め中（並び順・手動の位置とは別に持つ）
        Schema::create('packing_list_pins', function (Blueprint $table) {
            $table->id();
            // 退会すると一緒に消える
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // リストを消すと一緒に消える。共同編集から外された・抜けたときは、CollaborationService が消す
            $table->foreignId('packing_list_id')->constrained()->cascadeOnDelete();
            $table->timestamps();

            // 1人が同じリストを2回ピン留めしない（送り直しは insertOrIgnore で1行のまま）
            $table->unique(['user_id', 'packing_list_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('packing_list_pins');
    }
};

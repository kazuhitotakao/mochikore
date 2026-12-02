<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // D-170：「自分で並べた順」での、利用者ごとのリストの位置。共同編集のリストも人ごとに持ち、
        // ほかのメンバーの一覧は変えない。行のないリストは「まだ並べていない」で、一覧の一番上に出す
        Schema::create('packing_list_sort_orders', function (Blueprint $table) {
            $table->id();
            // 退会すると一緒に消える
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // リストを消すと一緒に消える。共同編集から外された・抜けたときは、CollaborationService が消す
            $table->foreignId('packing_list_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('sort_order');
            $table->timestamps();

            // 1人が同じリストに位置を2つ持たない
            $table->unique(['user_id', 'packing_list_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('packing_list_sort_orders');
    }
};
